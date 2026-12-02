// Facts are a snapshot of the submitted request. Recommendations never overwrite them.
export type RequestEvidence = Record<string, unknown> & { id: string; organisation_id: string };
export type BriefRecommendation = {
  understoodNeed: string; intervention: string; audience: string; outcomes: string;
  format: string; sessions: number; duration: string; resources: string;
  measurement: string; constraints: string; commercial: string;
};
export type SolutionBrief = {
  id: string; organisation_id: string; source_request_id: string;
  source_snapshot: RequestEvidence; recommendation: BriefRecommendation;
  status: "draft" | "approved"; version: number; approved_at: string | null;
  approved_by: string | null; presentation_resource_id: string | null;
  generation_token?: string | null;
};
export type ProposalOrigin = "root_recommended" | "special_interest" | "legacy";
const text = (value: unknown) => typeof value === "string" ? value.trim() : typeof value === "boolean" ? (value ? "Yes" : "No") : "";
const objectValue = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function submittedPayload(source: RequestEvidence) { return objectValue(source.submission_payload); }
function hasSubmittedPayload(source: RequestEvidence) { return !!source.submission_payload && typeof source.submission_payload === "object" && !Array.isArray(source.submission_payload); }
export function classifyProposalRequest(source: RequestEvidence): ProposalOrigin {
  const payload = submittedPayload(source);
  const requestSource = text(payload.source || source.source).toLowerCase();
  const initiativeKey = text(payload.initiative_key).toLowerCase();
  const initiative = text(payload.initiative).toLowerCase();
  const notes = text(payload.notes).toLowerCase();
  if (requestSource === "root-health-v2-special-interest" || initiativeKey === "employer-special-interest" ||
      initiative === "employer-requested special interest presentation" ||
      notes.includes("request type: employer-requested special interest presentation")) return "special_interest";
  if (requestSource === "root-health-v2" && initiativeKey && text(payload.recommendation_reason) &&
      text(payload.expected_outcome) && text(payload.workshop_title)) return "root_recommended";
  return "legacy";
}
export function proposalOriginLabel(origin: ProposalOrigin) {
  return origin === "root_recommended" ? "Root Recommended" : origin === "special_interest" ? "Employer-requested Special Interest" : "Legacy / unclassified";
}
export function requestFact(source: RequestEvidence, key: string) {
  const payload = submittedPayload(source);
  // New submissions preserve exactly what was supplied; intake defaults are
  // never promoted into client facts. Historical rows are explicitly labelled.
  return hasSubmittedPayload(source) ? text(payload[key]) : text(source[key]);
}
export const factFields = [
  ["client_organisation", "Client organisation"], ["contact_name", "Requester"],
  ["contact_email", "Requester email"], ["workshop_title", "Presentation subject"],
  ["initiative", "Initiative"], ["recommendation_reason", "Recommendation / request context"],
  ["desired_outcomes", "Intended outcomes"], ["expected_outcome", "Expected outcome submitted"],
  ["audience", "Target audience"], ["duration", "Duration"], ["delivery_format", "Delivery format"],
  ["location", "Delivery location"], ["delivery_preference", "Support option"],
  ["hr_additional_notes", "Additional HR requirements"], ["wants_discussion", "Discussion requested"],
  ["timing", "Timing"], ["notes", "Submitted request notes"], ["estimated_investment", "Budget clues"],
  ["measurement_requirements", "Measurement requirements"], ["constraints", "Constraints"],
] as const;
export function missingBriefInformation(source: RequestEvidence) {
  return factFields.filter(([key]) => !requestFact(source, key) || /to (be )?confirm|not specified|\btbc\b|\btbd\b/i.test(requestFact(source, key))).map(([, label]) => label);
}
export function proposeSolutionBrief(source: RequestEvidence): BriefRecommendation {
  const fact = (key: string) => requestFact(source, key);
  const origin = classifyProposalRequest(source);
  const subject = fact("workshop_title") || fact("intervention_name");
  const submittedOutcomes = fact("desired_outcomes") || fact("expected_outcome");
  const context = fact("recommendation_reason") || fact("notes");
  return {
    understoodNeed: origin === "special_interest"
      ? `Employer-requested subject: ${subject || "not provided"}. Desired outcomes are aspirations supplied by the employer, not measured results.`
      : context || subject || "No request context was recorded; clarify with the requester.",
    intervention: subject || "Subject not recorded — clarify before approval",
    audience: fact("audience"), outcomes: submittedOutcomes,
    format: fact("delivery_format") || "To confirm",
    sessions: 1, duration: fact("duration") || "To confirm",
    resources: fact("delivery_preference") || "Support option not recorded; confirm with the requester",
    measurement: fact("measurement_requirements") || "No measurement plan was supplied; agree an appropriate plan before delivery.",
    constraints: [fact("constraints"), fact("location") ? `Location: ${fact("location")}` : ""].filter(Boolean).join("\n"),
    commercial: "Pricing requires human review. No approved rate card is configured for this flow. This brief does not create or send a quote.",
  };
}
export function validateRecommendation(input: unknown): BriefRecommendation {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("Recommendation is required.");
  const fields = input as Record<string, unknown>;
  const result: Record<string, string | number> = {};
  for (const key of Object.keys(proposeSolutionBrief({ id: "", organisation_id: "" }))) {
    if (key === "sessions") continue;
    if (typeof fields[key] !== "string" || fields[key].length > 6000) throw Error(`Invalid ${key}.`);
    result[key] = fields[key].trim();
  }
  if (!Number.isInteger(fields.sessions) || Number(fields.sessions) < 1 || Number(fields.sessions) > 24) throw Error("Sessions must be between 1 and 24.");
  result.sessions = Number(fields.sessions);
  if (!result.intervention || !result.understoodNeed) throw Error("Intervention and understood need are required.");
  return result as BriefRecommendation;
}
export function presentationInput(brief: SolutionBrief) {
  const r = brief.recommendation;
  if (brief.status !== "approved") throw Error("Approve the brief before creating a presentation.");
  const unresolved = (value: string) => /^(to confirm|to be agreed|to discuss|not provided|subject not recorded)\b/i.test(value.trim());
  if (!r.audience || !r.outcomes || !r.duration || !r.format ||
      [r.intervention, r.audience, r.outcomes, r.duration, r.format].some(unresolved)) {
    throw Error("Confirm the presentation subject, audience, intended outcomes, duration and delivery format before approval.");
  }
  const origin = classifyProposalRequest(brief.source_snapshot);
  const originContext = origin === "special_interest"
    ? "Request origin: employer-requested Special Interest presentation, not a Root data-led recommendation. The requested outcomes are aspirations, not established results. No anonymous employee findings were supplied; do not claim they identified the subject."
    : origin === "root_recommended"
      ? "Request origin: Root Recommended. Preserve only the supplied aggregated recommendation context; do not invent workforce statistics, individual findings or measured causes."
      : "Request origin: legacy or unclassified. Its origin is not verified; do not present it as a Root evidence-led recommendation or infer missing request facts.";
  const sourceRequirements = [
    `Support option requested: ${requestFact(brief.source_snapshot, "delivery_preference") || "Not recorded"}`,
    `Delivery location: ${requestFact(brief.source_snapshot, "location") || "Not recorded"}`,
    `Additional HR requirements: ${requestFact(brief.source_snapshot, "hr_additional_notes") || "None recorded"}`,
    `Specialist discussion requested: ${requestFact(brief.source_snapshot, "wants_discussion") || "Not recorded"}`,
  ].join("\n");
  return {
    topic: r.intervention, goal: r.outcomes, audience: r.audience, duration: r.duration,
    deliveryMode: /hybrid/i.test(r.format) ? "hybrid" : /person|onsite|on-site/i.test(r.format) ? "in_person" : "online",
    notes: `${originContext}\nTreat the approved intended outcomes as goals, not evidence that those outcomes have occurred.\nReviewed interpretation (not client facts): ${r.understoodNeed}\nDelivery format: ${r.format}\n${sourceRequirements}\nSessions: ${r.sessions}\nConstraints: ${r.constraints}\nMeasurement plan (proposed): ${r.measurement}`,
    fillLevel: "draft", solutionBriefLayout: true,
  };
}
