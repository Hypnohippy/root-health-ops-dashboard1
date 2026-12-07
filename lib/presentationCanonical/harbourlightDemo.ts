import "server-only";
import resource from "./harbourlight-preview-resource.json";
import {
  adaptOpsResource,
  audiencePresentation,
  type AudienceViewPresentation,
  type CanonicalPresentation,
  type CanonicalSlideTeachingDesign,
} from "./model";
import { parsePresenterGuidance } from "./teachingGuidance";

export const HARBOURLIGHT_DEMO_RESOURCE_ID = "fictional-harbourlight-demo";

function section(notes: string, title: string) {
  return parsePresenterGuidance(notes).find(item => item.title === title)?.content || "";
}

function professionalTeachingDesign(model: CanonicalPresentation): CanonicalPresentation {
  return {
    ...model,
    slides: model.slides.map(slide => {
      const notes = slide.presenter.notes;
      const timingText = section(notes, "Timing");
      const match = timingText.match(/Total\s*:\s*(\d+)\s*min\s*;\s*Teaching\s*:\s*(\d+)\s*min\s*;\s*Participation\s*:\s*(\d+)\s*min\s*;\s*Discussion\s*:\s*(\d+)\s*min/i);
      const [total, teaching, participation, discussion] = match ? match.slice(1).map(Number) : [0, 0, 0, 0];
      const questions = section(notes, "Questions and responses");
      const question = questions.match(/(?:Audience question|Question)\s*:\s*([^\n]+)/i)?.[1]?.trim() || "";
      const likelyResponse = questions.match(/(?:Plausible|Likely) response\s*:\s*([^\n]+)/i)?.[1]?.trim() || "";
      const followUp = questions.match(/Follow-up(?: prompt)?\s*:\s*([^\n]+)/i)?.[1]?.trim() || "";
      const facilitation = section(notes, "Facilitation");
      const design: CanonicalSlideTeachingDesign = {
        learningObjective: slide.presenter.objective,
        commissioningRationale: "",
        commissioningAnchor: "",
        teachingApproach: "",
        keyConcepts: [],
        practicalSkill: "",
        workplaceExamples: [section(notes, "Workplace examples")].filter(Boolean),
        activity: {
          type: /pair|practice|role-play|exercise/i.test(facilitation) ? "practice" : "discussion",
          purpose: "",
          instructions: facilitation,
          debrief: "",
        },
        artworkDirection: slide.artwork.direction,
        composition: {
          artworkPlacement: slide.artwork.placement,
          textSafeArea: "",
          contrastTreatment: "",
        },
        privateGuidance: {
          teachingScript: section(notes, "Teaching script"),
          backgroundKnowledge: section(notes, "Background knowledge"),
          facilitation,
          discussion: { question, likelyResponse, followUp },
          timing: { total, teaching, participation, discussion },
          transition: section(notes, "Transition"),
          safeguards: section(notes, "Presenter safeguards"),
        },
      };
      return { ...slide, presenter: { ...slide.presenter, teachingDesign: design } };
    }),
  };
}

const presenterModel = professionalTeachingDesign(adaptOpsResource(resource));

/** Static, fictional and read-only: the audience result is allowlisted before it reaches the client. */
export function harbourlightDemoModel(view: "presenter"): CanonicalPresentation;
export function harbourlightDemoModel(view: "audience"): AudienceViewPresentation;
export function harbourlightDemoModel(view: "presenter" | "audience"): CanonicalPresentation | AudienceViewPresentation;
export function harbourlightDemoModel(view: "presenter" | "audience"): CanonicalPresentation | AudienceViewPresentation {
  if (view === "presenter") return presenterModel;
  const safe = audiencePresentation(presenterModel);
  return { title: safe.title, slides: safe.slides.map(slide => ({ ...slide, audience: { ...slide.audience, purpose: "" } })) };
}
