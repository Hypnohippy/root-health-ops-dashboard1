import { createHash, randomBytes } from "node:crypto";
import { audienceResource } from "@/lib/presentationAudience";

export type ExternalRole = "presenter" | "audience";
export type ExternalPrivateSection = { title: string; content: string };
export type ExternalConsultantBrief = {
  sourceStatus: string;
  employerContext: string;
  selectionRationale: string;
  audience: string;
  audienceKnowledge: string;
  learningObjectives: string[];
  intendedOutcomes: string;
  evidenceStatus: string;
  evidenceContext: string;
  limitations: string[];
  duration: string;
  deliveryFormat: string;
  equipment: string;
  preparation: string[];
  sessionRunSheet: Array<{ slide: number; title: string; objective: string; timing: string; activity: string; discussion: string }>;
};
export type ExternalSnapshot = {
  title: string;
  resourceType: string;
  objective: string;
  audience: ReturnType<typeof audienceResource>;
  /** Presenter-only commissioning context. Never included in audience projections. */
  consultantBrief: ExternalConsultantBrief | null;
  presenterSlides: Array<{ goal: string; notes: unknown; professionalGuidance: ExternalPrivateSection[] }>;
  artworkPaths: Record<string, string>;
};

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown) => typeof value === "string" ? value : "";
const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && !!item.trim()).map(item => item.trim()) : [];

function assertDeidentifiedText(source: string) {
  // Asset URLs can contain organisation UUIDs and date-like path segments; inspect
  // the supplied text while excluding those non-content references.
  const textOnly = source.replace(/https?:\/\/[^\s"'\\]+/g, " ");
  const identifiers = [
    /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/i,
    /(?:\+?\d[\d ()-]{7,}\d)/,
    /\b(?:employee|staff|person|participant)\s*(?:id|number|no\.?|#)\s*[:#-]?\s*[A-Z0-9-]+/i,
    /\b(?:employee|staff member|participant|colleague)\s+(?:named|called)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/,
    /\b(?:my|our)\s+(?:employee|team member|colleague)\s+said\s+[“"']/i,
  ];
  if (identifiers.some(pattern => pattern.test(textOnly))) throw new Error("Remove identifiable employee details from the commissioning brief before preparing external access.");
}

function consultantBriefFor(resource: Record<string, unknown>, content: Record<string, unknown>): ExternalConsultantBrief | null {
  const saved = asObject(content.canonical_source_brief);
  if (saved.version !== 1) return null;
  const values = asObject(saved.values);
  const plan = asObject(asObject(content.canonical_educational_plan).plan);
  const slides = Array.isArray(content.slides) ? content.slides : [];
  const requirements = text(values.requirements);
  const evidence = text(values.evidenceContext);
  const fictional = /fictional|synthetic|scenario context/i.test(`${requirements}\n${evidence}`);
  const selectedEquipment = requirements.match(/[^.\n]*(?:projector|screen|display|microphone|speaker|handout|flipchart|whiteboard|breakout)[^.\n]*/i)?.[0];
  return {
    sourceStatus: "Canonical commissioning fields copied from the saved presentation; not independently verified by Ops.",
    // Preserve the recorded brief verbatim: do not summarize or invent employer facts.
    employerContext: requirements || text(plan.brief_interpretation) || "Employer context is not recorded.",
    selectionRationale: text(values.rationale) || "No separate intervention-selection rationale is recorded. Do not attribute this commission to a Root evidence recommendation without a recorded source.",
    audience: text(values.audience) || "Audience details are not recorded.",
    audienceKnowledge: text(values.audienceKnowledgeLevel) || "Not recorded; confirm before delivery.",
    learningObjectives: (strings(content.learning_objectives).length ? strings(content.learning_objectives) : strings(plan.learning_objectives)).slice(0, 12),
    intendedOutcomes: text(values.intendedOutcomes) || "Intended outcomes are not recorded.",
    evidenceStatus: fictional ? "Fictional/synthetic commissioning context; not real workforce evidence." : evidence ? "Evidence context is recorded; its verification status is not established by Ops." : "No workforce evidence context is recorded.",
    evidenceContext: evidence || (fictional ? "Scenario evidence is included in the recorded requirements and is labelled fictional there." : "No separate evidence context is recorded."),
    limitations: [
      "Illustrative workplace examples are teaching scenarios, not reported employee events.",
      "Learning objectives are intended outcomes, not evidence of achieved or causal effects.",
      "Do not infer individual employee circumstances or invite personal health disclosures.",
      ...(text(values.sourceReference) ? [] : ["No Root Health V2 source reference is recorded; do not claim an evidence-engine recommendation."]),
    ],
    duration: text(values.duration) || "Not recorded; confirm before delivery.",
    deliveryFormat: text(values.deliveryContext) || "Not recorded; confirm before delivery.",
    equipment: selectedEquipment || "Equipment is not recorded; confirm room/display/audio setup and materials with the client before delivery.",
    preparation: [
      "Confirm venue or online setup, screen sharing, audio and activity materials; equipment details are not recorded separately.",
      "Read the slide-by-slide objectives, timings and private notes before delivery.",
      "Confirm any named local procedures or escalation contacts with the client; do not invent policy.",
      "Use only the recorded group-level context. Keep individual employee health information out of discussion.",
    ],
    sessionRunSheet: slides.map((raw, index) => {
      const slide = asObject(raw), design = asObject(slide.educational_design), guidance = asObject(design.private_guidance);
      const timing = asObject(guidance.timing), activity = asObject(design.activity), discussion = asObject(guidance.discussion);
      const total = Number(timing.total) || 0;
      return {
        slide: index + 1,
        title: text(slide.slide_title) || `Slide ${index + 1}`,
        objective: text(design.learning_objective || slide.slide_goal) || "Objective not recorded.",
        timing: total ? `${total} min total · ${Number(timing.teaching) || 0} teaching · ${Number(timing.participation) || 0} participation · ${Number(timing.discussion) || 0} discussion` : "Timing not recorded.",
        activity: [text(activity.instructions), text(activity.debrief) && `Debrief: ${text(activity.debrief)}`].filter(Boolean).join("\n\n") || "No activity separately recorded.",
        discussion: [text(discussion.question), text(discussion.likely_response) && `Likely response: ${text(discussion.likely_response)}`, text(discussion.follow_up) && `Follow-up: ${text(discussion.follow_up)}`].filter(Boolean).join("\n") || "No discussion prompt separately recorded.",
      };
    }),
  };
}

function professionalGuidanceFor(slide: Record<string, unknown>): ExternalPrivateSection[] {
  const design = asObject(slide.educational_design), guidance = asObject(design.private_guidance);
  if (!Object.keys(guidance).length) return [];
  const discussion = asObject(guidance.discussion), timing = asObject(guidance.timing), activity = asObject(design.activity);
  const script = text(guidance.teaching_script);
  const scriptCue = script.match(/^(.*?[.!?](?:\s|$)[\s\S]{0,240}?[.!?])(?:\s|$)/)?.[1] || script.slice(0, 280);
  const timingText = timing.total ? `Total ${timing.total} min; teaching ${timing.teaching ?? 0}; participation ${timing.participation ?? 0}; discussion ${timing.discussion ?? 0}.` : "Timing is not separately recorded.";
  return [
    { title: "Subject essentials", content: text(guidance.background_knowledge) },
    { title: "Teaching cue", content: scriptCue },
    { title: "Workplace examples", content: strings(design.workplace_examples).join("\n\n") },
    { title: "Facilitation", content: [text(activity.instructions), text(activity.debrief) && `Debrief: ${text(activity.debrief)}`, text(guidance.facilitation)].filter(Boolean).join("\n\n") },
    { title: "Questions and likely responses", content: [text(discussion.question) && `Question: ${text(discussion.question)}`, text(discussion.likely_response) && `Likely response: ${text(discussion.likely_response)}`, text(discussion.follow_up) && `Follow-up: ${text(discussion.follow_up)}`].filter(Boolean).join("\n") },
    { title: "Timing", content: timingText },
    { title: "Transition", content: text(guidance.transition) },
    { title: "Safeguards", content: text(guidance.safeguards) },
  ].filter(section => section.content.trim());
}

export function createCapabilityToken() {
  return randomBytes(32).toString("base64url");
}

export function hashCapabilityToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function validCapabilityToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

function safeStoragePath(urlValue: unknown, supabaseUrl: string, organisationId: string, resourceId: string) {
  if (typeof urlValue !== "string" || !urlValue) return null;
  let url: URL;
  try { url = new URL(urlValue); } catch { return null; }
  let base: URL;
  try { base = new URL(supabaseUrl); } catch { return null; }
  if (url.origin !== base.origin || url.search || url.hash || url.username || url.password) return null;
  const prefix = "/storage/v1/object/public/resource-library-images/";
  if (!url.pathname.startsWith(prefix)) return null;
  let path: string;
  try { path = decodeURIComponent(url.pathname.slice(prefix.length)); } catch { return null; }
  if (path.includes("..") || path.startsWith("/") || path.includes("\\") || path.includes("\0")) return null;
  const org = organisationId.toLowerCase();
  const resource = resourceId.toLowerCase();
  const permitted = path.startsWith(`${org}/presentations/`) || path.startsWith(`${org}/${resource}/`) || path.startsWith(`uploaded-slide-art/${org}/${resource}/`);
  return permitted ? path : null;
}

export function ownedArtworkPath(url: unknown, supabaseUrl: string, organisationId: string, resourceId: string) {
  return safeStoragePath(url, supabaseUrl, organisationId, resourceId);
}

export function buildExternalSnapshot(input: {
  resource: Record<string, unknown>;
  organisationId: string;
  supabaseUrl: string;
  deliveryId: string;
  artworkPaths: Record<string, string>;
}) : ExternalSnapshot {
  const resource = input.resource;
  const content = asObject(resource.content);
  const slides = Array.isArray(content.slides) ? content.slides : [];
  const canonicalBrief = asObject(content.canonical_source_brief);
  const canonicalBriefValues = asObject(canonicalBrief.values);
  if (canonicalBrief.version === 1) {
    assertDeidentifiedText(JSON.stringify({ brief: canonicalBrief.values, plan: content.canonical_educational_plan, slides }));
  }
  const artworkPaths: Record<string, string> = {};
  const copiedSlides = slides.map((raw, index) => {
    const slide = asObject(raw);
    const active = text(slide.active_image_source);
    const isUploaded = active === "upload" || active === "uploaded";
    const chosen = isUploaded ? slide.uploaded_image_url : slide.generated_image_url || slide.uploaded_image_url;
    const path = ownedArtworkPath(chosen, input.supabaseUrl, input.organisationId, text(resource.id));
    if (chosen && !path) throw new Error("A slide uses artwork outside this presentation’s approved organisation storage.");
    if (path) {
      const frozenPath = input.artworkPaths[String(index)];
      if (!frozenPath) throw new Error("Approved artwork could not be frozen for external delivery.");
      artworkPaths[String(index)] = frozenPath;
    }
    const endpoint = path ? `/api/external-presentations/${input.deliveryId}/artwork/${index}` : "";
    return {
      ...slide,
      uploaded_image_url: isUploaded ? endpoint : "",
      generated_image_url: isUploaded ? "" : endpoint,
      active_image_source: path ? (isUploaded ? "upload" : "generated") : "",
    };
  });
  const audienceInput = { ...resource, content: { ...content, slides: copiedSlides } };
  return {
    title: text(resource.title) || "Presentation",
    resourceType: text(resource.resource_type),
    objective: text(canonicalBrief.version === 1 ? canonicalBriefValues.objective : "") || text(content.presentationObjective || content.presentation_objective || content.objective),
    audience: audienceResource(audienceInput),
    consultantBrief: consultantBriefFor(resource, content),
    presenterSlides: slides.map(raw => {
      const slide = asObject(raw);
      return { goal: text(slide.slide_goal), notes: slide.speaker_notes ?? "", professionalGuidance: professionalGuidanceFor(slide) };
    }),
    artworkPaths,
  };
}

export function isDeliveryActive(row: { revoked_at?: string | null; expires_at?: string | null }, now = Date.now()) {
  if (row.revoked_at) return false;
  const expiry = Date.parse(String(row.expires_at || ""));
  return Number.isFinite(expiry) && expiry > now;
}

export function projectAudience(snapshot: ExternalSnapshot) {
  return snapshot.audience;
}
