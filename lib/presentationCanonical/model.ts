import { CANONICAL_PRESENTATION_VERSION, isPresentationLayout, layoutForLegacySlide, type PresentationLayout } from "./layouts";

type Json = Record<string, unknown>;
const object = (value: unknown): Json => value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
const text = (value: unknown, limit = 8000) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const strings = (value: unknown, limit = 8) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean).slice(0, limit) : [];

export type AudienceKnowledgeLevel = "beginner" | "experienced" | "instructor";
export type CanonicalBrief = {
  status: "recorded" | "legacy-partial";
  /** Exact employer name supplied in the approved commission; never inferred from prose. */
  employerName: string;
  /** Context explicitly approved for employer-facing documents. */
  employerContext: string;
  /** Separate context explicitly approved for the authorised external consultant. */
  consultantContext: string;
  consultantRationale: string;
  consultantShareApproved: boolean;
  /** Delivery arrangements explicitly approved for employer-facing documents. */
  deliveryArrangements: string;
  topic: string;
  interventionName: string;
  sourceReference: string;
  objective: string;
  audience: string;
  audienceKnowledgeLevel: AudienceKnowledgeLevel | "unspecified";
  instructorType: string;
  learnerAudience: string;
  deliveryContext: string;
  duration: string;
  tone: string;
  fillLevel: string;
  requirements: string;
  evidenceContext: string;
  intendedOutcomes: string;
  rationale: string;
};

export type CanonicalEducationalPlanV1 = {
  version: "root-educational-plan/1";
  briefInterpretation: string;
  audienceNeeds: string;
  instructionalRationale: string;
  evidenceBoundaries: string;
  learningObjectives: string[];
};
export type CanonicalEducationalPlanV2 = {
  version: "root-educational-plan/2";
  briefInterpretation: string;
  audienceNeeds: string;
  instructionalRationale: string;
  evidenceBoundaries: string;
  learningObjectives: string[];
  units: Array<{ unitNumber: number; purpose: string; learningObjective: string; approach: string; rationale: string; activityType: string; minutes: number }>;
};

export type CanonicalSlideTeachingDesign = {
  learningObjective: string;
  commissioningRationale: string;
  commissioningAnchor: string;
  teachingApproach: string;
  keyConcepts: string[];
  practicalSkill: string;
  workplaceExamples: string[];
  activity: { type: "practice" | "discussion" | "reflection" | "demonstration" | "none"; purpose: string; instructions: string; debrief: string };
  artworkDirection: string;
  composition: { artworkPlacement: "panel" | "background" | "none"; textSafeArea: string; contrastTreatment: string };
  privateGuidance: {
    teachingScript: string;
    backgroundKnowledge: string;
    facilitation: string;
    discussion: { question: string; likelyResponse: string; followUp: string };
    timing: { total: number; teaching: number; participation: number; discussion: number };
    transition: string;
    safeguards: string;
  };
};

export type CanonicalSlide = {
  id: string;
  layout: PresentationLayout;
  audience: { title: string; purpose: string; statements: string[]; prompt: string; columnHeadings?: [string, string] };
  artwork: { url: string; source: "generated" | "uploaded" | "none"; placement: "panel" | "background" | "none"; direction: string; alt: string; contrast?: "dark" | "light" };
  presenter: { notes: string; timing: string; objective: string; teachingDesign?: CanonicalSlideTeachingDesign };
};

export type CanonicalPresentation = {
  schemaVersion: typeof CANONICAL_PRESENTATION_VERSION;
  source: { resourceId: string; title: string; resourceType: string; brief: CanonicalBrief };
  educationalPlan?: CanonicalEducationalPlanV1 | CanonicalEducationalPlanV2;
  title: string;
  objective: string;
  audienceTakeaway: string;
  presentationStyle: string;
  learningObjectives: string[];
  audience: { description: string; knowledgeLevel: AudienceKnowledgeLevel | "unspecified" };
  delivery: { instructorType: string; context: string; duration: string; tone: string; fillLevel: string };
  slides: CanonicalSlide[];
};

function normaliseKnowledge(value: unknown): AudienceKnowledgeLevel | "unspecified" {
  return value === "beginner" || value === "experienced" || value === "instructor" ? value : "unspecified";
}

/** Snapshot the brief entered in the existing Resources Creator for new presentation records. */
export function sourceBriefFromCreator(input: unknown): Omit<CanonicalBrief, "status"> {
  const brief = object(input);
  const requirements = text(brief.requirements, 8000);
  const sourceReference = text(brief.sourceReference, 120) || requirements.match(/^(?:proposal request id|root health v2 reference|source request reference)\s*:\s*([^\r\n]{1,120})/im)?.[1]?.trim() || "";
  return {
    employerName: text(brief.employerName, 240),
    employerContext: text(brief.employerContext, 3000),
    consultantContext: text(brief.consultantContext, 3000),
    consultantRationale: text(brief.consultantRationale, 2000),
    consultantShareApproved: brief.consultantShareApproved === true,
    deliveryArrangements: text(brief.deliveryArrangements, 2000),
    topic: text(brief.topic, 240), interventionName: text(brief.interventionName || brief.topic, 240), sourceReference,
    objective: text(brief.objective, 2000), audience: text(brief.audience, 1000),
    audienceKnowledgeLevel: normaliseKnowledge(brief.audienceKnowledgeLevel), instructorType: text(brief.instructorType, 120),
    learnerAudience: text(brief.learnerAudience, 240), deliveryContext: text(brief.deliveryContext, 240),
    duration: text(brief.duration, 120), tone: text(brief.tone, 500), fillLevel: text(brief.fillLevel, 40),
    requirements, evidenceContext: text(brief.evidenceContext, 6000),
    intendedOutcomes: text(brief.intendedOutcomes, 3000), rationale: text(brief.rationale, 3000),
  };
}

function briefFromContent(content: Json): CanonicalBrief {
  const saved = object(content.canonical_source_brief);
  const source = object(saved.values);
  if (saved.version === 1) {
    return { status: "recorded", ...sourceBriefFromCreator(source) };
  }
  // Legacy records were not rewritten to invent a brief. Only facts present in the saved output are mapped.
  return {
    status: "legacy-partial", employerName: "", employerContext: "", consultantContext: "", consultantRationale: "", consultantShareApproved: false, deliveryArrangements: "",
    topic: text(content.title), interventionName: text(content.title), sourceReference: "",
    objective: text(content.objective), audience: text(content.audience),
    audienceKnowledgeLevel: "unspecified", instructorType: "", learnerAudience: text(content.intended_reader),
    deliveryContext: "", duration: text(content.duration || content.estimated_learning_time), tone: "", fillLevel: "",
    requirements: "", evidenceContext: "", intendedOutcomes: strings(content.learning_objectives).join("\n"),
    rationale: "Original Creator brief was not recorded on this legacy resource.",
  };
}

function selectedArtwork(slide: Json) {
  const active = text(slide.active_image_source).toLowerCase();
  const uploaded = text(slide.uploaded_image_url);
  const generated = text(slide.generated_image_url);
  if (active === "uploaded" && uploaded) return { url: uploaded, source: "uploaded" as const };
  if (active === "ai" && generated) return { url: generated, source: "generated" as const };
  if (uploaded) return { url: uploaded, source: "uploaded" as const };
  if (generated) return { url: generated, source: "generated" as const };
  return { url: "", source: "none" as const };
}

function teachingDesignFromContent(value: unknown): CanonicalSlideTeachingDesign | undefined {
  const design = object(value);
  if (!Object.keys(design).length) return undefined;
  const guidance = object(design.private_guidance);
  const discussion = object(guidance.discussion);
  const timing = object(guidance.timing);
  const activity = object(design.activity);
  const composition = object(design.composition);
  return {
    learningObjective: text(design.learning_objective, 1000),
    commissioningRationale: text(design.commissioning_rationale, 1500),
    commissioningAnchor: text(design.commissioning_anchor, 500),
    teachingApproach: text(design.teaching_approach, 1500),
    keyConcepts: strings(design.key_concepts, 12),
    practicalSkill: text(design.practical_skill, 1500),
    workplaceExamples: strings(design.workplace_examples, 8),
    activity: {
      type: ["practice", "discussion", "reflection", "demonstration", "none"].includes(String(activity.type)) ? activity.type as CanonicalSlideTeachingDesign["activity"]["type"] : "none",
      purpose: text(activity.purpose, 1000), instructions: text(activity.instructions, 3000), debrief: text(activity.debrief, 2000),
    },
    artworkDirection: text(design.artwork_direction || design.image_prompt, 3000),
    composition: {
      artworkPlacement: ["panel", "background", "none"].includes(String(composition.artwork_placement)) ? composition.artwork_placement as CanonicalSlideTeachingDesign["composition"]["artworkPlacement"] : "none",
      textSafeArea: text(composition.text_safe_area, 1000), contrastTreatment: text(composition.contrast_treatment, 1000),
    },
    privateGuidance: {
      teachingScript: text(guidance.teaching_script, 8000), backgroundKnowledge: text(guidance.background_knowledge, 3000),
      facilitation: text(guidance.facilitation, 4000),
      discussion: { question: text(discussion.question, 1200), likelyResponse: text(discussion.likely_response, 1200), followUp: text(discussion.follow_up, 1200) },
      timing: { total: Number(timing.total) || 0, teaching: Number(timing.teaching) || 0, participation: Number(timing.participation) || 0, discussion: Number(timing.discussion) || 0 },
      transition: text(guidance.transition, 1500), safeguards: text(guidance.safeguards, 2000),
    },
  };
}

/** Read-only adapter: maps current Resources JSON to v1 without mutating the input record. */
export function adaptOpsResource(resourceInput: unknown): CanonicalPresentation {
  const resource = object(resourceInput);
  const content = object(resource.content);
  const hasRecordedCreatorBrief = object(content.canonical_source_brief).version === 1;
  const rawSlides = Array.isArray(content.slides) ? content.slides : [];
  if (!rawSlides.length) throw new Error("This saved resource has no presentation slides.");
  const slides = rawSlides.map((raw, index): CanonicalSlide => {
    const slide = object(raw);
    const image = selectedArtwork(slide);
    const direction = object(slide.creative_direction);
    const placement = direction.artwork === "background" ? "background" : image.source === "none" ? "none" : "panel";
    const notes = text(slide.speaker_notes);
    const timing = notes.match(/(?:^|\n)\s*Timing\s*:?\s*([^\n]+)/i)?.[1]?.trim() || "";
    const teachingDesign = teachingDesignFromContent(slide.educational_design);
    return {
      id: text(slide.id, 100) || `slide-${index + 1}`,
      // New canonical Creator records carry a model-selected layout. Keep a neutral safe
      // fallback for malformed canonical records; title/index inference is legacy-only.
      layout: isPresentationLayout(slide.layout)
        ? slide.layout
        : hasRecordedCreatorBrief
          ? "framework"
          : layoutForLegacySlide(direction.layout || slide.layout, index),
      audience: { title: text(slide.slide_title, 240), purpose: text(slide.slide_goal, 1000), statements: strings(slide.bullets, 8), prompt: text(slide.audience_prompt, 2000) },
      artwork: { url: image.url, source: image.source, placement, direction: text(slide.visual_direction, 1000), alt: text(slide.artwork_alt || slide.image_alt || slide.visual_direction, 500) },
      presenter: { notes, timing, objective: text(slide.slide_goal, 1000), ...(teachingDesign ? { teachingDesign } : {}) },
    };
  });
  const brief = briefFromContent(content);
  const knowledgeLevel = brief.audienceKnowledgeLevel === "unspecified" ? "unspecified" : brief.audienceKnowledgeLevel;
  const objective = text(content.objective);
  const savedObjectives = strings(content.learning_objectives, 12);
  const learningObjectives = savedObjectives.length ? savedObjectives : [objective, ...slides.map(slide => slide.presenter.objective)].filter(Boolean).filter((value, index, all) => all.indexOf(value) === index).slice(0, 12);
  const savedPlan = object(content.canonical_educational_plan);
  const plan = object(savedPlan.plan);
  const educationalPlan = savedPlan.version === "root-educational-plan/2" ? {
    version: "root-educational-plan/2" as const,
    briefInterpretation: text(plan.brief_interpretation, 3000), audienceNeeds: text(plan.audience_needs, 3000),
    instructionalRationale: text(plan.instructional_rationale, 3000), evidenceBoundaries: text(plan.evidence_boundaries, 3000),
    learningObjectives: strings(plan.learning_objectives, 12),
    units: (Array.isArray(plan.units) ? plan.units : []).map((unit: Json) => ({
      unitNumber: Number(unit.unit_number) || 0, purpose: text(unit.purpose, 1000), learningObjective: text(unit.learning_objective, 1000),
      approach: text(unit.approach, 1000), rationale: text(unit.rationale, 1000), activityType: text(unit.activity_type, 40), minutes: Number(unit.minutes) || 0,
    })),
  } : savedPlan.version === "root-educational-plan/1" ? {
    version: "root-educational-plan/1" as const,
    briefInterpretation: text(plan.brief_interpretation, 3000),
    audienceNeeds: text(plan.audience_needs, 3000),
    instructionalRationale: text(plan.instructional_rationale, 3000),
    evidenceBoundaries: text(plan.evidence_boundaries, 3000),
    learningObjectives: strings(plan.learning_objectives, 12),
  } : undefined;
  return {
    schemaVersion: CANONICAL_PRESENTATION_VERSION,
    source: { resourceId: text(resource.id, 120), title: text(resource.title, 240), resourceType: text(resource.resource_type, 80), brief },
    ...(educationalPlan ? { educationalPlan } : {}),
    title: text(resource.title || content.title, 240), objective, audienceTakeaway: text(content.audience_takeaway),
    presentationStyle: text(content.presentation_style), learningObjectives,
    audience: { description: brief.audience || text(content.intended_reader || content.audience), knowledgeLevel },
    delivery: { instructorType: brief.instructorType, context: brief.deliveryContext, duration: brief.duration, tone: brief.tone, fillLevel: brief.fillLevel },
    slides,
  };
}

/** Audience projection is an allowlist; source brief and presenter guidance never cross this boundary. */
export function audiencePresentation(input: CanonicalPresentation) {
  return {
    schemaVersion: input.schemaVersion, title: input.title, employerName: input.source.brief.employerName, objective: input.objective,
    audienceTakeaway: input.audienceTakeaway, presentationStyle: input.presentationStyle,
    learningObjectives: input.learningObjectives, audience: input.audience,
    slides: input.slides.map(slide => ({ id: slide.id, layout: slide.layout, audience: slide.audience, artwork: slide.artwork })),
  };
}

export type AudiencePresentation = ReturnType<typeof audiencePresentation>;
export type AudienceViewPresentation = Pick<AudiencePresentation, "title" | "slides" | "employerName">;
