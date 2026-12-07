import { withTenantRoute } from "@/lib/tenantRoute.server";
import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { assessPresenterGuidance, assessTeachingScript, buildPresenterGuidancePrompt, buildTeachingScriptPrompt, planGuidanceTimings, type GuidanceSlideInput, type PresenterGuidanceContext } from "@/lib/presentationCanonical/teachingGuidance";

export const runtime = "nodejs";

const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";

type GeneratedGuidanceSlide = {
  slide_number: number;
  teaching_script: string;
  background_knowledge: string;
  workplace_examples: string;
  facilitation: string;
  audience_question: string;
  plausible_response: string;
  follow_up_prompt: string;
  timing: string;
  transition: string;
  presenter_safeguards: string;
};

function guidanceResponseSchema(count: number) {
  return {
    type: "object",
    additionalProperties: false,
    required: ["slides"],
    properties: {
      slides: {
        type: "array",
        minItems: count,
        maxItems: count,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["slide_number", "teaching_script", "background_knowledge", "workplace_examples", "facilitation", "audience_question", "plausible_response", "follow_up_prompt", "timing", "transition", "presenter_safeguards"],
          properties: {
            slide_number: { type: "integer" },
            teaching_script: { type: "string" },
            background_knowledge: { type: "string" },
            workplace_examples: { type: "string" },
            facilitation: { type: "string" },
            audience_question: { type: "string" },
            plausible_response: { type: "string" },
            follow_up_prompt: { type: "string" },
            timing: { type: "string" },
            transition: { type: "string" },
            presenter_safeguards: { type: "string" },
          },
        },
      },
    },
  };
}

function formatPresenterNotes(slide: GeneratedGuidanceSlide, timing?: { total: number; teaching: number; participation: number; discussion: number }) {
  return [
    `Teaching script:\n${slide.teaching_script}`,
    `Background knowledge:\n${slide.background_knowledge}`,
    `Workplace examples:\n${slide.workplace_examples}`,
    `Facilitation:\n${slide.facilitation}`,
    `Questions and responses:\nAudience question: ${slide.audience_question}\nPlausible response: ${slide.plausible_response}\nFollow-up prompt: ${slide.follow_up_prompt}`,
    `Timing:\n${timing ? `Total: ${timing.total} min; Teaching: ${timing.teaching} min; Participation: ${timing.participation} min; Discussion: ${timing.discussion} min.` : slide.timing}`,
    `Transition:\n${slide.transition}`,
    `Presenter safeguards:\n${slide.presenter_safeguards}`,
  ].join("\n\n");
}

function safe(value: unknown): string {
  return String(value || "").trim();
}

function cleanBullets(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input.map((x) => safe(x)).filter(Boolean);
}

function cleanSlides(input: unknown) {
  if (!Array.isArray(input)) return [];

  return input.map((slide: any) => ({
    slide_title: safe(slide?.slide_title),
    slide_goal: safe(slide?.slide_goal),
    bullets: cleanBullets(slide?.bullets).slice(0, 4),
    speaker_notes: safe(slide?.speaker_notes),
    audience_prompt: safe(slide?.audience_prompt),
    visual_direction: safe(slide?.visual_direction),
    image_prompt: safe(slide?.image_prompt),
    artwork_label: safe(slide?.artwork_label),
    artwork_chip: safe(slide?.artwork_chip),
  }));
}

function cleanGuidanceSlides(input: unknown): GuidanceSlideInput[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 8).map(slideValue => {
    const slide = slideValue && typeof slideValue === "object" && !Array.isArray(slideValue) ? slideValue as Record<string, unknown> : {};
    return {
      slide_number: Number.isInteger(slide.slide_number) ? Number(slide.slide_number) : undefined,
      slide_title: safe(slide.slide_title).slice(0, 240),
      slide_goal: safe(slide.slide_goal).slice(0, 1000),
      bullets: cleanBullets(slide.bullets).slice(0, 4).map(value => value.slice(0, 500)),
      audience_prompt: safe(slide.audience_prompt).slice(0, 1000),
      layout: safe(slide.layout).slice(0, 40),
      teaching_method: safe(slide.teaching_method).slice(0, 1200),
      next_slide_title: safe(slide.next_slide_title).slice(0, 240),
      existing_notes: safe(slide.existing_notes).slice(0, 5000),
    };
  });
}

const bounded = (value: unknown, limit = 3000) => safe(value).slice(0, limit);

function providerFailure(error: unknown) {
  const value = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const cause = value.cause && typeof value.cause === "object" ? value.cause as Record<string, unknown> : {};
  const status = Number.isInteger(value.status) ? Number(value.status) : null;
  const transportCode = typeof cause.code === "string" ? cause.code : typeof value.code === "string" ? value.code : "";
  if (status === 401 || status === 403) return { category: "provider_authentication", status };
  if (status === 429) return { category: "provider_rate_or_quota_limit", status };
  if (status !== null) return { category: status >= 500 ? "provider_unavailable" : "provider_request_rejected", status };
  if (/^(ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET|CERT_|ERR_TLS)/.test(transportCode) || String(value.name || "").includes("APIConnection")) {
    return { category: "provider_transport", status: null };
  }
  if (String(value.name || "").includes("Abort")) return { category: "provider_timeout", status: null };
  return { category: "provider_request_failed", status: null };
}

function reportGuidanceFailure(requestId: string, operation: string, category: string, status: number | null) {
  // Deliberately omit exceptions, prompt/context, response text, request headers and credentials.
  // Stringify explicitly: Next's local dev logger has rendered object arguments
  // as `{}`, which hides the safe stage/category fields needed for diagnosis.
  console.error(`[presenter-guidance] ${JSON.stringify({ requestId, operation, category, status })}`);
  return { operation, category, status, requestId };
}

export const POST = withTenantRoute(async function POST(req: NextRequest, tenant) {
  try {
    if (!OPENAI_API_KEY) {
      return NextResponse.json(
        { error: "AI generation is not configured.", diagnostic: { operation: "configuration", category: "server_key_missing", status: null } },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));

    if (body?.presenterGuidanceSliceOnly === true) {
      const requestId = randomUUID();
      let operation = "request_validation";
      try {
        const resourceId = safe(body?.resourceId);
        const slideNumbers = Array.isArray(body?.slideNumbers) ? body.slideNumbers : [];
        if (!resourceId || slideNumbers.length < 1 || slideNumbers.length > 3 || slideNumbers.some((number: unknown) => !Number.isInteger(number) || Number(number) < 1 || Number(number) > 8) || new Set(slideNumbers).size !== slideNumbers.length) {
          return NextResponse.json({ error: "A saved presentation ID and one to three unique slide numbers are required.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_input", 400) }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
        }

        operation = "saved_resource_read";
        const { data: resource, error: resourceError } = await supabaseAdmin
          .from("resource_library")
          .select("id,organisation_id,title,content")
          .eq("id", resourceId)
          .eq("organisation_id", tenant.organisationId)
          .maybeSingle();
        if (resourceError) return NextResponse.json({ error: "The saved presentation could not be read.", diagnostic: reportGuidanceFailure(requestId, operation, "resource_read_failed", 503) }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
        if (!resource) return NextResponse.json({ error: "Presentation not found.", diagnostic: reportGuidanceFailure(requestId, operation, "resource_not_found", 404) }, { status: 404, headers: { "Cache-Control": "private, no-store" } });

        const content = resource.content as Record<string, unknown>;
        const rawSlides = Array.isArray(content.slides) ? content.slides as Array<Record<string, unknown>> : [];
        if (rawSlides.length !== 8) return NextResponse.json({ error: "The saved eight-slide presentation is required.", diagnostic: reportGuidanceFailure(requestId, operation, "saved_outline_mismatch", 409) }, { status: 409, headers: { "Cache-Control": "private, no-store" } });

        const brief = content.canonical_source_brief && typeof content.canonical_source_brief === "object"
          ? (content.canonical_source_brief as Record<string, unknown>).values as Record<string, unknown> || {}
          : {};
        const allSlides = cleanGuidanceSlides(rawSlides.map((slide, index) => ({ ...slide, slide_number: index + 1, existing_notes: slide.speaker_notes })));
        const context: PresenterGuidanceContext = {
          presentationTitle: safe(content.title) || safe(resource.title),
          objective: bounded(content.objective || brief.objective, 2000),
          audience: bounded(brief.audience, 1000),
          knowledgeLevel: bounded(brief.audienceKnowledgeLevel, 40) || "beginner",
          instructor: bounded(brief.instructorType, 120),
          deliveryContext: bounded(brief.deliveryContext, 240),
          duration: bounded(brief.duration, 120),
          requirements: bounded(brief.requirements, 4000),
          evidenceContext: bounded(brief.evidenceContext, 3000),
          intendedOutcomes: bounded(brief.intendedOutcomes || content.audience_takeaway, 2000),
        };
        const fullTimingPlan = planGuidanceTimings(context.duration, allSlides);
        if (!fullTimingPlan) return NextResponse.json({ error: "The saved workshop duration cannot be scheduled safely.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_workshop_timing", 422) }, { status: 422, headers: { "Cache-Control": "private, no-store" } });

        const methods = body?.teachingMethods && typeof body.teachingMethods === "object" ? body.teachingMethods as Record<string, unknown> : {};
        const slides = slideNumbers.map((number: number) => {
          const index = number - 1;
          return {
            ...allSlides[index],
            teaching_method: bounded(methods[String(number)], 1200),
            planned_timing: fullTimingPlan[index],
            next_slide_title: allSlides[index + 1]?.slide_title || "Workshop close",
          };
        });
        const guidancePrompt = buildPresenterGuidancePrompt(context, slides);
        const client = new OpenAI({ apiKey: OPENAI_API_KEY, maxRetries: 0, timeout: 180_000 });
        operation = "openai_responses_create";
        const response = await client.responses.create({
          model: "gpt-4o-mini",
          max_output_tokens: 8000,
          input: [
            { role: "system", content: guidancePrompt.system },
            { role: "user", content: guidancePrompt.user },
          ],
          text: { format: { type: "json_schema", name: "saved_slide_presenter_guidance", strict: true, schema: guidanceResponseSchema(slides.length) } },
        });
        if (response.status === "incomplete") return NextResponse.json({ error: "Presenter guidance response was incomplete and was not saved.", diagnostic: reportGuidanceFailure(requestId, "provider_response_completion", "provider_output_incomplete", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });

        operation = "structured_output_parse";
        let generated: { slides: GeneratedGuidanceSlide[] };
        try {
          generated = JSON.parse(response.output_text || "") as { slides: GeneratedGuidanceSlide[] };
        } catch {
          return NextResponse.json({ error: "Presenter guidance generation returned an invalid result.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_provider_output", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
        }
        const orderedProvider = [...(generated.slides || [])].sort((a, b) => a.slide_number - b.slide_number);
        if (orderedProvider.length !== slides.length || orderedProvider.some((slide, index) => slide.slide_number !== slides[index].slide_number)) {
          return NextResponse.json({ error: "Presenter guidance did not match the selected slide numbers.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_provider_output", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
        }
        const ordered = orderedProvider.map((slide, index) => ({ slide_number: slide.slide_number, slide_title: slides[index].slide_title, teaching_method: slides[index].teaching_method, speaker_notes: formatPresenterNotes(slide, fullTimingPlan[slides[index].slide_number - 1]) }));
        const selectedMinutes = slides.reduce((sum: number, slide: GuidanceSlideInput) => sum + (slide.planned_timing?.total || 0), 0);
        operation = "guidance_completeness_validation";
        const assessment = assessPresenterGuidance(ordered, `${selectedMinutes} minutes`);
        if (!assessment.complete) {
          const issueSections = assessment.issues.reduce<Record<string, number>>((counts, issue) => {
            counts[issue.section] = (counts[issue.section] || 0) + 1;
            return counts;
          }, {});
          return NextResponse.json({ error: "Presenter guidance is incomplete and was not saved.", code: "PRESENTER_GUIDANCE_INCOMPLETE", diagnostic: reportGuidanceFailure(requestId, operation, "guidance_incomplete", 422), assessment: { slideCount: assessment.slideCount, expectedMinutes: assessment.expectedMinutes, allocatedMinutes: assessment.allocatedMinutes, issueCount: assessment.issues.length, issueSections }, candidateGuidance: { slides: ordered, passedCompleteness: false } }, { status: 422, headers: { "Cache-Control": "private, no-store" } });
        }
        return NextResponse.json({ success: true, resourceId, guidance: { slides: ordered }, readiness: { status: "complete-needs-human-review", noviceDeliveryReady: false, assessment: "section-and-timing-completeness", selectedMinutes, workshopMinutes: parseInt(context.duration, 10) } }, { headers: { "Cache-Control": "private, no-store" } });
      } catch (error) {
        const failure = providerFailure(error);
        const status = failure.status && failure.status >= 500 ? 502 : failure.status === 401 || failure.status === 403 ? 502 : 503;
        return NextResponse.json({ error: "Presenter guidance request failed; existing notes were not changed.", diagnostic: reportGuidanceFailure(requestId, operation, failure.category, failure.status) }, { status, headers: { "Cache-Control": "private, no-store" } });
      }
    }

    if (body?.presenterTeachingScriptOnly === true) {
      const requestId = randomUUID();
      let operation = "request_validation";
      try {
        const resourceId = safe(body?.resourceId);
        const slideNumber = Number(body?.slideNumber);
        if (!resourceId || !Number.isInteger(slideNumber) || slideNumber < 1 || slideNumber > 8) {
          return NextResponse.json({ error: "A saved presentation ID and slide number are required.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_input", 400) }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
        }

        operation = "saved_resource_read";
        const { data: resource, error: resourceError } = await supabaseAdmin
          .from("resource_library")
          .select("id,organisation_id,title,content")
          .eq("id", resourceId)
          .eq("organisation_id", tenant.organisationId)
          .maybeSingle();
        if (resourceError) return NextResponse.json({ error: "The saved presentation could not be read.", diagnostic: reportGuidanceFailure(requestId, operation, "resource_read_failed", 503) }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
        if (!resource) return NextResponse.json({ error: "Presentation not found.", diagnostic: reportGuidanceFailure(requestId, operation, "resource_not_found", 404) }, { status: 404, headers: { "Cache-Control": "private, no-store" } });

        const content = resource.content as Record<string, unknown>;
        const rawSlides = Array.isArray(content.slides) ? content.slides : [];
        const sourceSlide = rawSlides[slideNumber - 1] as Record<string, unknown> | undefined;
        if (!sourceSlide) return NextResponse.json({ error: "Slide not found.", diagnostic: reportGuidanceFailure(requestId, operation, "slide_not_found", 404) }, { status: 404, headers: { "Cache-Control": "private, no-store" } });

        const brief = content.canonical_source_brief && typeof content.canonical_source_brief === "object"
          ? (content.canonical_source_brief as Record<string, unknown>).values as Record<string, unknown> || {}
          : {};
        const allSlides = cleanGuidanceSlides(rawSlides);
        const context: PresenterGuidanceContext = {
          presentationTitle: safe(content.title) || safe(resource.title),
          objective: bounded(content.objective || brief.objective, 2000),
          audience: bounded(brief.audience, 1000),
          knowledgeLevel: bounded(brief.audienceKnowledgeLevel, 40) || "beginner",
          instructor: bounded(brief.instructorType, 120),
          deliveryContext: bounded(brief.deliveryContext, 240),
          duration: bounded(brief.duration, 120),
          requirements: bounded(brief.requirements, 4000),
          evidenceContext: bounded(brief.evidenceContext, 3000),
          intendedOutcomes: bounded(brief.intendedOutcomes || content.audience_takeaway, 2000),
        };
        const timingPlan = planGuidanceTimings(context.duration, allSlides);
        const teachingMinutes = timingPlan?.[slideNumber - 1]?.teaching || 2;
        const slide = { ...cleanGuidanceSlides([sourceSlide])[0], teaching_method: bounded(body?.teachingMethod, 1200) };
        const nextSlide = rawSlides[slideNumber] ? cleanGuidanceSlides([rawSlides[slideNumber]])[0] : undefined;
        const prompt = buildTeachingScriptPrompt(context, slide, teachingMinutes, safe(sourceSlide.speaker_notes).slice(0, 5000), nextSlide);
        const client = new OpenAI({ apiKey: OPENAI_API_KEY, maxRetries: 0, timeout: 120_000 });
        operation = "openai_script_generation";
        const response = await client.responses.create({
          model: "gpt-4o-mini",
          max_output_tokens: 1800,
          input: [
            { role: "system", content: prompt.system },
            { role: "user", content: prompt.user },
          ],
          text: {
            format: {
              type: "json_schema",
              name: "presenter_teaching_script",
              strict: true,
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["teaching_script"],
                properties: { teaching_script: { type: "string" } },
              },
            },
          },
        });
        if (response.status === "incomplete") return NextResponse.json({ error: "The teaching script response was incomplete and was not saved.", diagnostic: reportGuidanceFailure(requestId, "provider_response_completion", "provider_output_incomplete", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
        operation = "structured_output_parse";
        let generated: { teaching_script: string };
        try {
          generated = JSON.parse(response.output_text || "") as { teaching_script: string };
        } catch {
          return NextResponse.json({ error: "The teaching script response was invalid and was not saved.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_provider_output", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
        }
        operation = "teaching_script_validation";
        const assessment = assessTeachingScript(generated.teaching_script, teachingMinutes);
        if (!assessment.complete) return NextResponse.json({ error: "The teaching script did not meet the spoken-delivery checks and was not saved.", diagnostic: reportGuidanceFailure(requestId, operation, "teaching_script_incomplete", 422), assessment: { sentences: assessment.sentences, allocatedMinutes: assessment.allocatedMinutes, issues: assessment.issues }, candidateTeachingScript: generated.teaching_script, passedCompleteness: false }, { status: 422, headers: { "Cache-Control": "private, no-store" } });
        return NextResponse.json({ success: true, resourceId, slideNumber, teachingMinutes, teachingScript: generated.teaching_script, assessment }, { headers: { "Cache-Control": "private, no-store" } });
      } catch (error) {
        const failure = providerFailure(error);
        const status = failure.status && failure.status >= 500 ? 502 : failure.status === 401 || failure.status === 403 ? 502 : 503;
        return NextResponse.json({ error: "Teaching script request failed; saved notes were not changed.", diagnostic: reportGuidanceFailure(requestId, operation, failure.category, failure.status) }, { status, headers: { "Cache-Control": "private, no-store" } });
      }
    }

    if (body?.presenterGuidanceOnly === true) {
      const requestId = randomUUID();
      let operation = "request_validation";
      try {
      const slides = cleanGuidanceSlides(body?.slides);
      if (!slides.length || slides.some(slide => !slide.slide_title || !slide.slide_goal)) {
        return NextResponse.json({ error: "A presentation with titled slides and teaching goals is required.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_input", 400) }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
      }
      const context: PresenterGuidanceContext = {
        presentationTitle: bounded(body?.title, 240),
        objective: bounded(body?.objective, 2000),
        audience: bounded(body?.audience, 1000),
        knowledgeLevel: bounded(body?.audienceKnowledgeLevel, 40) || "beginner",
        instructor: bounded(body?.instructor, 120),
        deliveryContext: bounded(body?.deliveryContext, 240),
        duration: bounded(body?.duration, 120),
        requirements: bounded(body?.requirements, 4000),
        evidenceContext: bounded(body?.evidenceContext, 3000),
        intendedOutcomes: bounded(body?.intendedOutcomes, 2000),
      };
      const timingPlan = planGuidanceTimings(context.duration, slides);
      const promptSlides = slides.map((slide, index) => ({ ...slide, planned_timing: timingPlan?.[index] }));
      const guidancePrompt = buildPresenterGuidancePrompt(context, promptSlides);
      const client = new OpenAI({ apiKey: OPENAI_API_KEY, maxRetries: 0, timeout: 180_000 });
      operation = "openai_responses_create";
      const response = await client.responses.create({
        model: "gpt-4o-mini",
        max_output_tokens: 16_000,
        input: [
          // The saved commissioning brief is sufficient here. Do not add the
          // organisation profile or unrelated business context to this
          // notes-only provider request.
          { role: "system", content: guidancePrompt.system },
          { role: "user", content: guidancePrompt.user },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "presenter_guidance_only",
            strict: true,
            schema: guidanceResponseSchema(slides.length),
          },
        },
      });
      if (response.status === "incomplete") {
        operation = "provider_response_completion";
        return NextResponse.json({
          error: "Presenter guidance response was incomplete and was not saved.",
          diagnostic: reportGuidanceFailure(requestId, operation, "provider_output_incomplete", 502),
        }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
      }
      let generated: { slides: GeneratedGuidanceSlide[] };
      operation = "structured_output_parse";
      try {
        generated = JSON.parse(response.output_text || "") as { slides: GeneratedGuidanceSlide[] };
      } catch {
        return NextResponse.json({ error: "Presenter guidance generation returned an invalid result.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_provider_output", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
      }
      const generatedOrdered = [...(generated.slides || [])].sort((a, b) => a.slide_number - b.slide_number);
      if (generatedOrdered.length !== slides.length || generatedOrdered.some((slide, index) => slide.slide_number !== (slides[index].slide_number || index + 1))) {
        return NextResponse.json({ error: "Presenter guidance did not match the existing slide order.", diagnostic: reportGuidanceFailure(requestId, operation, "invalid_provider_output", 502) }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
      }
      const ordered = generatedOrdered.map((slide, index) => ({
        slide_number: slide.slide_number,
        slide_title: slides[index].slide_title,
        teaching_method: slides[index].teaching_method,
        speaker_notes: formatPresenterNotes(slide, timingPlan?.[index]),
      }));
      operation = "guidance_completeness_validation";
      const assessment = assessPresenterGuidance(ordered, context.duration);
      if (!assessment.complete) {
        const issueSections = assessment.issues.reduce<Record<string, number>>((counts, issue) => {
          counts[issue.section] = (counts[issue.section] || 0) + 1;
          return counts;
        }, {});
        return NextResponse.json({
          error: "Presenter guidance is incomplete and was not saved. Review the flagged sections before retrying.",
          code: "PRESENTER_GUIDANCE_INCOMPLETE",
          diagnostic: reportGuidanceFailure(requestId, operation, "guidance_incomplete", 422),
          assessment: {
            slideCount: assessment.slideCount,
            expectedMinutes: assessment.expectedMinutes,
            allocatedMinutes: assessment.allocatedMinutes,
            issueCount: assessment.issues.length,
            issueSections,
          },
        }, { status: 422, headers: { "Cache-Control": "private, no-store" } });
      }
      return NextResponse.json({
        success: true,
        guidance: { slides: ordered },
        readiness: { status: "complete-needs-human-review", noviceDeliveryReady: false, assessment: "section-and-timing-completeness", allocatedMinutes: assessment.allocatedMinutes },
      }, { headers: { "Cache-Control": "private, no-store" } });
      } catch (error) {
        const failure = providerFailure(error);
        const status = failure.status && failure.status >= 500 ? 502 : failure.status === 401 || failure.status === 403 ? 502 : 503;
        return NextResponse.json({
          error: "Presenter guidance request failed; existing notes were not changed.",
          diagnostic: reportGuidanceFailure(requestId, operation, failure.category, failure.status),
        }, { status, headers: { "Cache-Control": "private, no-store" } });
      }
    }

    const title = safe(body?.title);
    const objective = safe(body?.objective);
    const promise = safe(body?.promise);
    const audienceTakeaway = safe(body?.audience_takeaway);
    const presentationStyle = safe(body?.presentation_style);
    const closingInvitation = safe(body?.closing_invitation);
    const instruction = safe(body?.instruction);
    const slides = cleanSlides(body?.slides);

    if (!instruction) {
      return NextResponse.json(
        { error: "instruction is required." },
        { status: 400 }
      );
    }

    if (!slides.length) {
      return NextResponse.json(
        { error: "slides are required." },
        { status: 400 }
      );
    }

    const client = new OpenAI({ apiKey: OPENAI_API_KEY });

    const system = [
      "You are a thoughtful presentation editor for the supplied business.",
      "Your job is to improve an entire presentation draft.",
      "You must preserve the core topic unless the instruction clearly asks to change it.",
      "Make the presentation more useful, polished, and delivery-ready.",
      "Use UK spelling.",
      "Follow the shared factual-claims and subject-specific safety rules.",
      "Respect the user's free-text tone instruction. Do not force a predefined tone.",
      "Preserve supplied learning objectives and factual claims. Do not add evidence, diagnoses, measured findings, policy or outcome claims that are not in the source.",
      "Bullets should be concise and clear for slides.",
      "Speaker notes should be practical and fuller than bullets.",
      "Audience prompts should be gentle and optional.",
      "visual_direction should stay short and design-focused.",
      "image_prompt should stay short and suitable for tasteful non-photorealistic presentation artwork.",
      "Keep the same number of slides.",
      "Return only valid JSON matching the schema.",
    ].join(" ");

    const prompt = [
      title ? `Title: ${title}` : "",
      objective ? `Objective: ${objective}` : "",
      promise ? `Promise: ${promise}` : "",
      audienceTakeaway ? `Audience takeaway: ${audienceTakeaway}` : "",
      presentationStyle ? `Presentation style: ${presentationStyle}` : "",
      closingInvitation ? `Closing invitation: ${closingInvitation}` : "",
      "",
      `Improve this entire presentation using this instruction: ${instruction}`,
      "",
      "Current slides:",
      JSON.stringify(slides, null, 2),
      "",
      "Important rules:",
      "- Return a full updated presentation, not partial fields.",
      "- Keep the same number of slides.",
      "- Keep each slide with 2 to 4 bullets.",
      "- Keep the overall flow coherent across the whole deck.",
      "- If the instruction changes tone or audience, reflect that across all slides.",
      "- If the instruction changes the visual direction, update visual_direction and image_prompt on each relevant slide.",
      "- Keep artwork_label short.",
      "- Keep artwork_chip short.",
    ]
      .filter(Boolean)
      .join("\n");

    const schema = {
      name: "business_improved_presentation",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "objective",
          "audience_takeaway",
          "presentation_style",
          "slides",
          "closing_invitation",
        ],
        properties: {
          title: { type: "string" },
          objective: { type: "string" },
          audience_takeaway: { type: "string" },
          presentation_style: { type: "string" },
          closing_invitation: { type: "string" },
          slides: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              additionalProperties: false,
              required: [
                "slide_title",
                "slide_goal",
                "bullets",
                "speaker_notes",
                "audience_prompt",
                "visual_direction",
                "image_prompt",
                "artwork_label",
                "artwork_chip",
              ],
              properties: {
                slide_title: { type: "string" },
                slide_goal: { type: "string" },
                bullets: {
                  type: "array",
                  minItems: 2,
                  maxItems: 4,
                  items: { type: "string" },
                },
                speaker_notes: { type: "string" },
                audience_prompt: { type: "string" },
                visual_direction: { type: "string" },
                image_prompt: { type: "string" },
                artwork_label: { type: "string" },
                artwork_chip: { type: "string" },
              },
            },
          },
        },
      },
    } as const;

    const resp = await client.responses.create({
      model: "gpt-4o-mini",
      input: [...tenant.messages,
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      text: {
        format: {
          type: "json_schema",
          ...schema,
        },
      },
    });

    const raw = resp.output_text || "";

    let parsed: any = null;

    try {
      parsed = JSON.parse(raw);
    } catch {
      return NextResponse.json(
        {
          error: "AI did not return valid JSON",
          raw: raw.slice(0, 2000),
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      presentation: parsed,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Presentation improvement failed" },
      { status: 500 }
    );
  }
}, { generation: true, write: true });
