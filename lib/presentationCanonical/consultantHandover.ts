import type { CanonicalPresentation, CanonicalSlide } from "./model";
import { parsePresenterGuidance } from "./teachingGuidance";

const UNKNOWN = "Not recorded in the saved commission; confirm with the commissioning contact before delivery.";
const words = (value: string) => value.trim().split(/\s+/).filter(Boolean).length;
const durationFrom = (value: string) => Number(value.match(/\d+/)?.[0] || 0);

function privateText(slide: CanonicalSlide, label: string) {
  const structured = slide.presenter.teachingDesign?.privateGuidance;
  if (structured) {
    const guide = structured;
    const design = slide.presenter.teachingDesign!;
    if (label === "Teaching script") return guide.teachingScript;
    if (label === "Background knowledge") return guide.backgroundKnowledge;
    if (label === "Workplace examples") return design.workplaceExamples.join("\n\n");
    if (label === "Facilitation") return [guide.facilitation, design.activity.instructions && `Activity: ${design.activity.instructions}`, design.activity.debrief && `Debrief: ${design.activity.debrief}`].filter(Boolean).join("\n\n");
    if (label === "Questions and responses") return [guide.discussion.question && `Audience question: ${guide.discussion.question}`, guide.discussion.likelyResponse && `Likely response: ${guide.discussion.likelyResponse}`, guide.discussion.followUp && `Follow-up: ${guide.discussion.followUp}`].filter(Boolean).join("\n\n");
    if (label === "Timing") return `Total: ${guide.timing.total} min; Teaching: ${guide.timing.teaching} min; Participation: ${guide.timing.participation} min; Discussion: ${guide.timing.discussion} min`;
    if (label === "Transition") return guide.transition;
    if (label === "Presenter safeguards") return guide.safeguards;
  }
  return parsePresenterGuidance(slide.presenter.notes).find(section => section.title === label)?.content || "";
}

function timingFor(slide: CanonicalSlide) {
  const structured = slide.presenter.teachingDesign?.privateGuidance.timing;
  if (structured && structured.total > 0) return structured;
  const raw = privateText(slide, "Timing");
  const values = [...raw.matchAll(/(?:Total|Teaching|Participation|Discussion)\s*:\s*(\d+(?:\.\d+)?)/gi)].map(match => Number(match[1]));
  if (values.length >= 4) return { total: values[0], teaching: values[1], participation: values[2], discussion: values[3] };
  const total = durationFrom(slide.presenter.timing);
  return { total, teaching: 0, participation: 0, discussion: 0 };
}

function assertNoDirectIdentifiers(model: CanonicalPresentation) {
  const privateSource = [
    model.source.brief.requirements, model.source.brief.evidenceContext, model.source.brief.rationale,
    model.educationalPlan?.briefInterpretation, model.educationalPlan?.audienceNeeds, model.educationalPlan?.evidenceBoundaries,
    ...model.slides.flatMap(slide => [slide.presenter.notes, slide.presenter.teachingDesign?.privateGuidance.teachingScript, slide.presenter.teachingDesign?.privateGuidance.backgroundKnowledge]),
  ].filter(Boolean).join("\n");
  const patterns = [
    /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/i,
    /\b(?:employee|staff|person|participant)\s+(?:id\b|number\b|no\.?\b)\s*[:#-]?\s*[A-Z0-9-]+\b|\b(?:employee|staff|person|participant)#\s*[A-Z0-9-]+\b/i,
    /\b(?:employee|staff member|participant|colleague)\s+(?:named|called)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/,
    /\b(?:my|our) (?:employee|team member|colleague) said\s+[“"']/i,
  ];
  if (patterns.some(pattern => pattern.test(privateSource))) {
    throw new Error("Consultant handover is blocked because the saved commission or presenter notes may contain identifying employee details. Remove or aggregate them before sharing.");
  }
}

export type ConsultantHandoverSlide = {
  number: number;
  title: string;
  objective: string;
  timing: ReturnType<typeof timingFor>;
  activity: string;
  guidance: Array<{ title: string; content: string }>;
};

export type ConsultantHandover = {
  title: string;
  employerName: string;
  presentationTitle: string;
  fictional: boolean;
  sourceStatus: string;
  context: string;
  selectionRationale: string;
  evidenceStatus: string;
  evidenceContext: string;
  audience: string;
  audienceKnowledge: string;
  objectives: string[];
  intendedOutcomes: string;
  limitations: string[];
  duration: string;
  deliveryFormat: string;
  equipment: string;
  preparation: string[];
  slides: ConsultantHandoverSlide[];
  plannedMinutes: number;
  timingCoherent: boolean;
  warnings: string[];
};

/** Creates an evidence-labelled private consultant handover from the saved record only. */
export function buildConsultantHandover(model: CanonicalPresentation): ConsultantHandover {
  assertNoDirectIdentifiers(model);
  const brief = model.source.brief;
  if (!brief.consultantShareApproved) {
    throw new Error("Consultant handover requires explicit approval to share the saved context with an authorised consultant.");
  }
  const plan = model.educationalPlan;
  const sourceText = [brief.requirements, brief.evidenceContext, plan?.briefInterpretation].filter(Boolean).join("\n");
  const fictional = /fictional|synthetic|scenario context/i.test(sourceText);
  const duration = brief.duration || model.delivery.duration || UNKNOWN;
  const expectedMinutes = durationFrom(duration);
  const slides = model.slides.map((slide, index) => {
    const design = slide.presenter.teachingDesign;
    const guidance = ["Teaching script", "Background knowledge", "Workplace examples", "Facilitation", "Questions and responses", "Timing", "Transition", "Presenter safeguards"]
      .map(title => ({ title, content: privateText(slide, title).trim() }))
      .filter(section => section.content);
    const activity = design?.activity;
    return {
      number: index + 1,
      title: slide.audience.title || `Slide ${index + 1}`,
      objective: slide.presenter.objective || slide.audience.purpose || "Objective not separately recorded.",
      timing: timingFor(slide),
      activity: [activity?.purpose, activity?.instructions, activity?.debrief].filter(Boolean).join("\n\n") || privateText(slide, "Facilitation"),
      guidance,
    };
  });
  const plannedMinutes = slides.reduce((sum, slide) => sum + slide.timing.total, 0);
  const timingCoherent = expectedMinutes > 0 && plannedMinutes === expectedMinutes && slides.every(slide => {
    const t = slide.timing;
    return t.total > 0 && t.teaching + t.participation + t.discussion === t.total;
  });
  const limitations = [
    ...(brief.consultantContext ? ["Use only the context explicitly approved for consultant sharing; this export does not independently verify its source."] : []),
    "Client information is reproduced as recorded; it is not presented as independently verified by Root Health Ops.",
    "Illustrative workplace examples are fictional teaching scenarios, not reported employee events.",
    "Intended outcomes are learning aims, not achieved results or evidence of causal effectiveness. Root Health V2 retains responsibility for intervention assessment.",
    ...(brief.sourceReference ? [] : ["No Root Health V2 source reference is recorded in this resource; do not claim an evidence-engine recommendation." ]),
  ];
  const equipment = /\b(?:projector|screen|display|microphone|speaker|handout|flipchart|whiteboard|breakout)\b/i.test(brief.deliveryArrangements)
    ? brief.deliveryArrangements.match(/[^.\n]*(?:projector|screen|display|microphone|speaker|handout|flipchart|whiteboard|breakout)[^.\n]*/i)?.[0] || UNKNOWN
    : "No equipment list is recorded. Confirm the room or online setup, display, audio and any materials before delivery.";
  const preparation = [
    "Confirm the delivery format and venue or online setup; the saved brief does not specify the equipment list.",
    "Before delivery, ask the client’s authorised local lead to confirm the applicable procedures and contact roles for breaks and cover, guest safety, handovers and rota concerns. Do not invent local policy or escalation routes.",
    "Review the recorded evidence status and limitations. Present only the labelled, authorised aggregate context; do not infer individual employee conditions or invite personal health disclosures.",
    "Open the editable PowerPoint and check its private notes before the session. For online delivery, share the audience slideshow/window only; keep Presenter View and notes on the private screen.",
    "Use the fictional cases provided. Let participants answer by voice, chat, observer role or pass; do not require personal disclosure.",
  ];
  const warnings = [
    ...(brief.status === "legacy-partial" ? ["The original commissioning brief was not fully recorded; unknown client details are not inferred."] : []),
    ...(!brief.consultantContext ? ["No consultant-approved commissioning context is recorded; confirm the relevant context before delivery."] : []),
    ...slides.flatMap(slide => slide.guidance.length < 8 ? [`Slide ${slide.number} has incomplete structured presenter guidance; review before delivery.`] : []),
    ...(!timingCoherent ? [`Recorded slide timings (${plannedMinutes} minutes) do not add coherently to the commissioned duration (${expectedMinutes || "unknown"} minutes).`] : []),
    ...(!brief.deliveryContext ? ["Delivery format is not recorded; confirm with the commissioning contact."] : []),
  ];
  return {
    title: model.source.brief.employerName
      ? `${model.source.brief.employerName} — Consultant Delivery Brief`
      : `Draft — Presenter Preparation Guide`,
    employerName: model.source.brief.employerName,
    presentationTitle: model.source.brief.employerName
      ? `${model.source.brief.employerName} — ${model.source.brief.interventionName || model.source.brief.topic || model.title}`
      : `Draft — ${model.source.brief.interventionName || model.source.brief.topic || model.title}`,
    fictional,
    sourceStatus: brief.status === "recorded" ? "Complete commissioning fields are saved with this presentation." : "Only a partial historical brief is available; missing details are not inferred.",
    context: brief.consultantContext || "No consultant-approved context is recorded; confirm the relevant information with the authorised commissioning contact.",
    selectionRationale: brief.consultantRationale || "No consultant-approved selection rationale is recorded. Describe this as the intervention in the saved commission; do not attribute it to a Root recommendation without a recorded source.",
    evidenceStatus: fictional ? "Fictional commissioning and scenario context; not real workforce evidence." : brief.consultantContext ? "Only context approved for consultant sharing is included; its verification status is not established by this export." : "No consultant-approved workforce context is recorded.",
    evidenceContext: fictional ? "Fictional commissioning context only; no real workforce evidence is represented." : brief.consultantContext ? "Only the context explicitly approved for the consultant is included here. Its source verification status is not established by this export." : "No consultant-approved evidence context was supplied.",
    audience: brief.audience || model.audience.description || UNKNOWN,
    audienceKnowledge: brief.audienceKnowledgeLevel === "unspecified" ? UNKNOWN : brief.audienceKnowledgeLevel,
    objectives: model.learningObjectives,
    intendedOutcomes: brief.intendedOutcomes || model.objective || UNKNOWN,
    limitations,
    duration,
    deliveryFormat: brief.deliveryContext || UNKNOWN,
    equipment,
    preparation,
    slides,
    plannedMinutes,
    timingCoherent,
    warnings,
  };
}

export function consultantHandoverCounts(handover: ConsultantHandover) {
  const scripts = handover.slides.map(slide => slide.guidance.find(section => section.title === "Teaching script")?.content || "");
  return { slides: handover.slides.length, spokenScriptWords: scripts.reduce((sum, script) => sum + words(script), 0), plannedMinutes: handover.plannedMinutes };
}
