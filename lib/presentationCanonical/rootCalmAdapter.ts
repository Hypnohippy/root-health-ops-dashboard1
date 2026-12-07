import { ROOT_PRESET } from "@/lib/creativeDirection";
import type { CanonicalSlide } from "./model";

/** Adapt the canonical audience projection to Root's established shared slide renderer. */
type RootAudienceSlide = Pick<CanonicalSlide, "layout" | "audience" | "artwork">;

export function rootCalmSlideProps(slide: RootAudienceSlide, employerName = "") {
  const source = slide.artwork.source;
  const placement = slide.artwork.placement;
  const layout = String(slide.layout) === "reflection" ? "exercise" : slide.layout;
  const contrast = slide.artwork.contrast || (layout === "divider" || layout === "evidence" ? "light" : "dark");
  return {
    slide: {
      slide_title: slide.audience.title,
      purpose: slide.audience.purpose,
      bullets: slide.audience.statements,
      audience_prompt: slide.audience.prompt,
      layout,
      generated_image_url: source === "generated" ? slide.artwork.url : "",
      uploaded_image_url: source === "uploaded" ? slide.artwork.url : "",
      active_image_source: source === "generated" ? "ai" : source === "uploaded" ? "upload" : "",
      creative_direction: {
        ...ROOT_PRESET,
        layout,
        artwork: placement === "panel" || placement === "background" ? placement : "none",
        focal: "center",
        contrast,
      },
    },
    employerName,
    ...(layout === "evidence" ? {
      evidenceHeadings: slide.audience.columnHeadings || ["What is known", "What to learn next"] as [string, string],
      evidenceEyebrow: "WORKPLACE CONTEXT",
    } : {}),
  };
}

type GuidanceSlide = CanonicalSlide;

/** Concise professional cues derived from the approved per-slide teaching design. */
export function professionalGuidanceSections(slide: GuidanceSlide) {
  const design = slide.presenter.teachingDesign;
  if (!design) return null;
  const activity = design.activity;
  const discussion = design.privateGuidance.discussion;
  const timing = design.privateGuidance.timing;
  const scriptOpening = design.privateGuidance.teachingScript.trim().split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  const sections = [
    { title: "Teaching cues", body: [design.teachingApproach, ...design.keyConcepts, design.practicalSkill].filter(Boolean).join("\n\n") },
    { title: "Subject essentials", body: design.privateGuidance.backgroundKnowledge },
    { title: "Teaching cue from the approved script", body: scriptOpening },
    { title: "Workplace examples", body: design.workplaceExamples.join("\n\n") },
    { title: "Facilitation", body: [activity.purpose, activity.instructions, activity.debrief].filter(Boolean).join("\n\n") },
    { title: "Questions", body: [discussion.question, discussion.likelyResponse && `Likely response: ${discussion.likelyResponse}`, discussion.followUp && `Follow-up: ${discussion.followUp}`].filter(Boolean).join("\n\n") },
    { title: "Timing", body: `${timing.total} minutes total · ${timing.teaching} teaching · ${timing.participation} participation · ${timing.discussion} discussion` },
    { title: "Transition", body: design.privateGuidance.transition },
    { title: "Safeguards", body: design.privateGuidance.safeguards },
  ].filter(section => section.body.trim());
  return sections;
}
