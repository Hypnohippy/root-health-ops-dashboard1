import type { CanonicalPresentation } from "./model";

export type EmployerProposal = {
  title: string;
  presentationTitle: string;
  employerName: string;
  nameConfirmed: boolean;
  intervention: string;
  context: string;
  audience: string;
  objectives: string[];
  intendedOutcomes: string;
  duration: string;
  deliveryFormat: string;
  deliveryArrangements: string;
  limitation: string;
};

/** Allowlist for employer-facing material. Private commissioning notes, evidence details,
 * partner terms and presenter guidance are deliberately never copied into this projection. */
export function buildEmployerProposal(model: CanonicalPresentation): EmployerProposal {
  const brief = model.source.brief;
  const employerName = brief.employerName.trim();
  const intervention = brief.interventionName || brief.topic || model.title;
  return {
    title: employerName ? `${employerName} — Workplace Wellbeing Proposal` : "Draft — Workplace Wellbeing Proposal",
    presentationTitle: employerName ? `${employerName} — ${intervention}` : `Draft — ${intervention}`,
    employerName,
    nameConfirmed: !!employerName,
    intervention,
    context: brief.employerContext,
    audience: brief.audience,
    objectives: model.learningObjectives,
    intendedOutcomes: brief.intendedOutcomes || brief.objective || model.objective,
    duration: brief.duration || model.delivery.duration,
    deliveryFormat: brief.deliveryContext || model.delivery.context,
    deliveryArrangements: brief.deliveryArrangements,
    limitation: "Intended outcomes are learning aims, not guaranteed results. Intervention feedback and workforce outcome assessment remain with Root Health V2.",
  };
}
