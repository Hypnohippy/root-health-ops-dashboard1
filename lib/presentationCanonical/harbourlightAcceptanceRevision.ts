import "server-only";
import { audiencePresentation, type AudienceViewPresentation, type CanonicalPresentation } from "./model";
import { harbourlightDemoModel } from "./harbourlightDemo";

/**
 * A separate, read-only fictional acceptance edition. It reuses the saved outline,
 * canonical teaching plan and complete private notes, while changing only audience
 * composition/copy and the edition's locally bundled artwork.
 */
export const HARBOURLIGHT_REVISION_2_ID = "fictional-harbourlight-acceptance-revision-2";

const slideDesign = [
  {
    layout: "hero" as const,
    statements: ["Fatigue can narrow attention and slow decisions.", "Notice a work cue; ask what support is needed."],
    prompt: "",
    direction: "Editorial hotel reception at a shift change: a front-desk colleague checks a work log while the lobby wakes, showing the real task context behind fatigue without diagnosing a person.",
    alt: "Hotel reception colleague reviewing a shift log in a softly lit lobby.",
  },
  {
    layout: "evidence" as const,
    statements: ["Guest requests, calls and room issues can collide.", "Shift patterns, breaks and cover shape recovery."],
    columnHeadings: ["On shift", "Between shifts"] as [string, string],
    prompt: "",
    direction: "Editorial hotel lobby with staff coordinating a guest request, ringing phone and changing queue; convey competing demands clearly, not generic stress symbolism.",
    alt: "Hotel team coordinating guest requests during a busy lobby period.",
  },
  {
    layout: "evidence" as const,
    statements: ["Missed details, irritability or tiredness can be cues to check in.", "A cue is not a diagnosis or proof of one cause."],
    columnHeadings: ["Possible work cues", "What we cannot infer"] as [string, string],
    prompt: "",
    direction: "Supportive front-desk conversation between a hotel colleague and supervisor after a demanding shift; use attentive posture and a visible work context, with no medical imagery or diagnostic labels.",
    alt: "Hotel supervisor listening to a colleague in a calm work conversation.",
  },
  {
    layout: "exercise" as const,
    statements: ["Share what is known and still unconfirmed.", "Agree the next owner and usual route.", "Ask the receiver to confirm the action."],
    prompt: "A room is not confirmed ready. What must the next shift know?",
    direction: "Two hotel reception colleagues exchange a shift log beside a key rack; make the handover and next action visually legible, no written words or invented hotel policy.",
    alt: "Hotel reception colleagues reviewing a shift handover log.",
  },
  {
    layout: "summary" as const,
    statements: ["Pause and steady the breath when safe.", "Use a covered break for water or a gentle stretch.", "Recovery helps; it cannot replace workload support."],
    prompt: "Which option could fit a safe, covered moment?",
    direction: "Hotel housekeeper taking a genuine short break in a staff room, setting down a trolley, drinking water and gently stretching; warm, respectful, recognisably hospitality work.",
    alt: "Hotel housekeeper taking a short water break in a staff room.",
  },
  {
    layout: "framework" as const,
    statements: ["Notice when tasks are competing.", "Ask a supervisor to clarify what can wait.", "Agree cover or a next step together."],
    prompt: "",
    direction: "Hotel supervisor and front-desk colleague calmly review a busy shift task list and agree priorities; show shared responsibility, not an employee coping alone.",
    alt: "Hotel colleague and supervisor discussing workload priorities together.",
  },
  {
    layout: "framework" as const,
    statements: ["Describe the work pattern and its effect.", "Ask for practical support or a decision.", "Use established routes for urgent concerns."],
    prompt: "",
    direction: "Hotel operations manager listening to a staff member and reviewing a rota or break-cover plan; supportive and practical, without promises of a specific outcome.",
    alt: "Hotel manager and team member reviewing a work schedule and support options.",
  },
  {
    layout: "summary" as const,
    statements: ["Choose one realistic next-shift action.", "Name one work condition needing shared support."],
    prompt: "What is one practical next step for your next shift?",
    direction: "Small hotel team huddle at shift change with a supervisor facilitating an agreed next step; varied hospitality roles, attentive expressions and authentic hotel context.",
    alt: "Hotel team agreeing a practical next step during a shift huddle.",
  },
] as const;

const source = harbourlightDemoModel("presenter");
const presenterModel: CanonicalPresentation = {
  ...source,
  source: { ...source.source, resourceId: HARBOURLIGHT_REVISION_2_ID },
  presentationStyle: "Root Calm Premium · fictional visual acceptance revision 2",
  slides: source.slides.map((slide, index) => {
    const design = slideDesign[index];
    return {
      ...slide,
      layout: design.layout,
      audience: {
        ...slide.audience,
        statements: [...design.statements],
        prompt: design.prompt,
        ...( "columnHeadings" in design ? { columnHeadings: [...design.columnHeadings] as [string, string] } : { columnHeadings: undefined }),
      },
      artwork: {
        ...slide.artwork,
        url: `/demo/harbourlight-revision-2/slide-${index + 1}.webp`,
        source: "generated" as const,
        placement: "panel" as const,
        direction: design.direction,
        alt: design.alt,
        contrast: "dark" as const,
      },
    };
  }),
};

export function harbourlightAcceptanceRevisionModel(view: "presenter"): CanonicalPresentation;
export function harbourlightAcceptanceRevisionModel(view: "audience"): AudienceViewPresentation;
export function harbourlightAcceptanceRevisionModel(view: "presenter" | "audience"): CanonicalPresentation | AudienceViewPresentation;
export function harbourlightAcceptanceRevisionModel(view: "presenter" | "audience"): CanonicalPresentation | AudienceViewPresentation {
  if (view === "presenter") return presenterModel;
  const safe = audiencePresentation(presenterModel);
  return { title: safe.title, employerName: safe.employerName, slides: safe.slides.map(slide => ({ ...slide, audience: { ...slide.audience, purpose: "" } })) };
}
