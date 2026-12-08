/** Staged educational contract. Plans and teaching units are versioned independently. */
export const EDUCATIONAL_PLAN_VERSION = "root-educational-plan/2" as const;
export const TEACHING_UNIT_VERSION = "root-teaching-unit/1" as const;

type Issue = { slide: number; field: string; reason: string };
const record = (v: any) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
const str = (v: any) => typeof v === "string" ? v.trim() : "";
const words = (v: string) => (v.match(/[\p{L}\p{N}’'-]+/gu) || []).length;

export function parseWorkshopMinutes(value: string): number | null {
  const m = String(value || "").toLowerCase().match(/\b(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/);
  if (!m) return null;
  const n = Number(m[1]);
  return /hours?|hrs?/.test(m[2]) ? n * 60 : n;
}

export function legacySpeakerNotes(designInput: any): string {
  const design = record(designInput), guide = record(design.private_guidance), discussion = record(guide.discussion), timing = record(guide.timing);
  const sections: Array<[string, string]> = [
    ["Teaching script", str(guide.teaching_script)], ["Background knowledge", str(guide.background_knowledge)],
    ["Workplace examples", Array.isArray(design.workplace_examples) ? design.workplace_examples.filter(Boolean).join("\n") : ""],
    ["Facilitation", `${str(guide.facilitation)}${str(design.activity?.instructions) ? `\nActivity: ${str(design.activity.instructions)}` : ""}${str(design.activity?.debrief) ? `\nDebrief: ${str(design.activity.debrief)}` : ""}`.trim()],
    ["Questions and responses", `Audience question: ${str(discussion.question)}\nPlausible response: ${str(discussion.likely_response)}\nFollow-up prompt: ${str(discussion.follow_up)}`.trim()],
    ["Timing", `Total: ${Number(timing.total) || 0} min; Teaching: ${Number(timing.teaching) || 0} min; Participation: ${Number(timing.participation) || 0} min; Discussion: ${Number(timing.discussion) || 0} min`],
    ["Transition", str(guide.transition)], ["Presenter safeguards", str(guide.safeguards)],
  ];
  return sections.map(([label, value]) => `${label}:\n${value || "Not applicable; use professional judgement."}`).join("\n\n");
}

/** A plan is compact: it specifies learning decisions, not finished slide copy. */
function assessPlanCore(planInput: any, duration = "") {
  const p = record(planInput); const issues: Issue[] = [];
  for (const field of ["brief_interpretation", "audience_needs", "instructional_rationale", "evidence_boundaries"]) {
    if (words(str(p[field])) < 8) issues.push({ slide: 0, field, reason: "Plan needs a specific, usable explanation." });
  }
  if (!Array.isArray(p.learning_objectives) || p.learning_objectives.length < 2 || p.learning_objectives.some((x: any) => words(str(x)) < 3)) issues.push({ slide: 0, field: "learning_objectives", reason: "Include at least two observable learning objectives." });
  const expectedMinutes = parseWorkshopMinutes(duration);
  if (!expectedMinutes || expectedMinutes < 20 || expectedMinutes > 240) issues.push({ slide: 0, field: "duration", reason: "Workshop duration must be explicit and between 20 and 240 minutes." });
  return { complete: issues.length === 0, issues, expectedMinutes, allocatedMinutes: 0 };
}
export function assessEducationalPlanDraft(plan: any, duration: string) { return assessPlanCore(plan, duration); }

/** Conditional, unit-level checks avoid requiring activities on slides that do not need them. */
export function assessTeachingUnit(unitInput: any, brief = "") {
  const u = record(unitInput), d = record(u.educational_design), g = record(d.private_guidance), activity = record(d.activity), composition = record(d.composition);
  const timing = record(g.timing); const teaching = Number(timing.teaching) || 0;
  const issues: Issue[] = []; const slide = Number(u.unit_number) || 0;
  const required = (field: string, value: any, min = 8) => { if (words(str(value)) < min) issues.push({ slide, field, reason: `Needs at least ${min} meaningful words.` }); };
  required("learning_objective", d.learning_objective, 5); required("teaching_approach", d.teaching_approach, 8);
  required("slide_title", u.slide_title, 2); required("slide_goal", u.slide_goal, 3);
  if (!Array.isArray(u.bullets) || u.bullets.length < 1 || u.bullets.length > 3) issues.push({ slide, field: "bullets", reason: "Use one to three essential audience-facing statements; keep explanation and facilitation in private guidance." });
  if (Array.isArray(u.bullets) && u.bullets.some((item: unknown) => words(str(item)) > 24)) issues.push({ slide, field: "audience_density", reason: "Shorten a long audience statement to its essential learning point; preserve its explanation in private guidance." });
  if (str(u.audience_prompt) && words(str(u.audience_prompt)) > 24) issues.push({ slide, field: "audience_density", reason: "Keep the audience question concise; move activity instructions to private facilitation guidance." });
  required("teaching_script", g.teaching_script, Math.max(80, Math.ceil(teaching * 65)));
  if ((str(g.teaching_script).match(/[.!?](?:\s|$)/g) || []).length < 3) issues.push({ slide, field: "teaching_script_depth", reason: "Use a complete spoken explanation with several connected sentences, not a prompt or summary." });
  required("background_knowledge", g.background_knowledge, 20);
  if (!Array.isArray(d.workplace_examples) || !d.workplace_examples.some((x: any) => words(str(x)) >= 5)) issues.push({ slide, field: "workplace_examples", reason: "Include a concrete example relevant to the commissioning context, or explain why an example is not relevant." });
  const activityType = str(activity.type);
  if (activityType !== "none") { required("activity.instructions", activity.instructions, 10); required("activity.debrief", activity.debrief, 8); }
  if (activityType !== "none" || str(u.audience_prompt)) {
    required("facilitation", g.facilitation, 10); required("discussion.question", g.discussion?.question, 4); required("discussion.follow_up", g.discussion?.follow_up, 4);
  }
  required("timing", g.timing, 0);
  const total = Number(timing.total), participation = Number(timing.participation), discussion = Number(timing.discussion);
  if (![total, teaching, participation, discussion].every(Number.isFinite) || total <= 0 || teaching < 0 || participation < 0 || discussion < 0 || total !== teaching + participation + discussion) issues.push({ slide, field: "timing", reason: "Timing must be explicit and its parts must sum to the unit total." });
  required("transition", g.transition, 8); required("safeguards", g.safeguards, 12); required("artwork_direction", d.artwork_direction, 8);
  const participationText = [u.audience_prompt, activity.instructions, g.discussion?.question].map(str).join(" ");
  if (/\b(?:share|describe|tell us about|talk about)\b.{0,80}\b(?:your|personal|recent|own)\b/i.test(participationText) && !/\b(?:optional|if you wish|hypothetical|fictional|without sharing personal)\b/i.test(participationText)) {
    issues.push({ slide, field: "privacy", reason: "Activities must not require personal disclosure; use optional, fictional or general work scenarios." });
  }
  const audienceCopy = [u.slide_title, u.slide_goal, ...(Array.isArray(u.bullets) ? u.bullets : []), u.audience_prompt].map(str).join(" ");
  if (/\b(?:private|presenter|speaker|facilitator)\s+(?:notes?|guidance|script)\b|\bin a private note\b/i.test(audienceCopy)) {
    issues.push({ slide, field: "audience_privacy", reason: "Audience-facing copy must not refer to private presenter material; phrase reflection as an audience activity." });
  }
  if (!str(composition.text_safe_area) || !str(composition.contrast_treatment)) issues.push({ slide, field: "composition", reason: "Specify a readable text area and contrast treatment." });
  const allText = [u.slide_title, u.slide_goal, ...(u.bullets || []), d.teaching_approach, d.practical_skill, g.teaching_script, ...(d.workplace_examples || [])].join(" ").toLowerCase();
  if (/\bguarantees?\b|\b(?:will|can|does)\s+(?:prevent|cure|eliminate|treat)\b|\bproven to\b|\b(?:you|participants?|employees?|staff)\s+(?:are|have been|has been)\s+diagnosed\b|\b(?:you|participants?|employees?|staff)\s+(?:have|has)\s+(?:anxiety|depression|ptsd|burnout)\b|\b(?:will|can)\s+(?:greatly\s+|significantly\s+|dramatically\s+)?(?:improve|reduce|increase|boost)\s+(?:stress|health|wellbeing|well-being|performance|guest\s+satisfaction|service\s+quality|team\s+dynamics)\b/i.test(allText)) issues.push({ slide, field: "claims", reason: "Remove unsupported clinical or outcome claims." });
  if (/\b(?:name|email)\s*:\s*[^\s]+@[^\s]+/i.test(allText)) issues.push({ slide, field: "privacy", reason: "Remove identifiable personal information." });
  if (brief && str(d.commissioning_rationale).length < 15) issues.push({ slide, field: "commissioning_rationale", reason: "Explain how this unit responds to the commissioning brief." });
  if (/generic slide|works for every audience|universal example/i.test(str(d.commissioning_rationale))) issues.push({ slide, field: "commissioning_rationale", reason: "Explain this unit's actual relationship to the brief rather than using generic rationale." });
  return { complete: issues.length === 0, issues, words: words(str(g.teaching_script)) };
}

/** Convert only known validator field names into bounded repair guidance; never echo caller text into a provider prompt. */
export function canonicalUnitRepairFeedback(input: any, requestedUnitNumbers: number[]) {
  const allowed: Record<string, string> = {
    teaching_script: "Write complete ready-to-say dialogue that teaches the concept for its declared teaching time; do not count activities or prompts as speech.",
    teaching_script_depth: "Replace the short summary with several connected explanatory sentences.",
    audience_privacy: "Remove references to private notes, presenter scripts or facilitator guidance from audience-facing titles, statements and prompts. If reflection is intended, invite an optional individual reflection in audience language.",
    audience_density: "Reduce visible audience copy to its essential point and one concise prompt. Preserve full explanations and practical instructions in private presenter guidance.",
    privacy: "Remove prompts for real personal or health disclosure; use an optional fictional or general work scenario.",
    "activity.debrief": "Add a practical close that draws out the learning without soliciting personal disclosures.",
    "activity.instructions": "Give clear, safe instructions for the planned activity.",
    safeguards: "Give specific professional-boundary and uncertainty guidance for this slide.",
    claims: "Remove unsupported health, performance or causal outcome claims.",
    workplace_examples: "Use a concrete example grounded in the commissioning brief.",
    background_knowledge: "Explain necessary concepts in plain English for a novice presenter.",
    facilitation: "Explain how to introduce, facilitate and close the planned participation.",
    transition: "Write a natural spoken bridge to the next learning unit.",
    composition: "Choose a composition and text-safe area that keeps text legible around artwork.",
  };
  const requested = new Set(requestedUnitNumbers.map(Number));
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  return input.slice(0, 24).flatMap((item: any) => {
    const slide = Number(item?.slide), field = String(item?.field || "");
    if (!requested.has(slide) || !allowed[field]) return [];
    const key = `${slide}:${field}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [`Unit ${slide} (${field}): ${allowed[field]}`];
  });
}

export function assessEducationalWorkshop(plan: any, units: any[], duration: string, brief = "") {
  const planCheck = assessPlanCore(plan, duration); const issues: Issue[] = [...planCheck.issues];
  if (units.length < 4 || units.length > 10) issues.push({ slide: 0, field: "unit_count", reason: "A workshop needs four to ten purposeful teaching units." });
  const ids = units.map((u: any) => Number(u.unit_number));
  if (new Set(ids).size !== ids.length || ids.some((n: number, i: number) => n !== i + 1)) issues.push({ slide: 0, field: "progression", reason: "Units must appear once each in a coherent ordered sequence." });
  units.forEach(unit => issues.push(...assessTeachingUnit(unit, brief).issues));
  const allocatedMinutes = units.reduce((sum, u) => sum + (Number(u?.educational_design?.private_guidance?.timing?.total) || 0), 0);
  const expectedMinutes = planCheck.expectedMinutes;
  if (expectedMinutes && Math.abs(allocatedMinutes - expectedMinutes) > 1) issues.push({ slide: 0, field: "workshop_timing", reason: `Unit time totals ${allocatedMinutes}; requested duration is ${expectedMinutes} minutes.` });
  const canonical = units.map((u: any) => `${str(u.slide_title)} ${str(u.slide_goal)} ${(u.bullets || []).join(" ")}`.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim());
  if (new Set(canonical).size !== canonical.length) issues.push({ slide: 0, field: "duplication", reason: "Remove repeated teaching units." });
  const objectives = Array.isArray(plan.learning_objectives) ? plan.learning_objectives : [];
  const tokens = (value: string) => value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 4 && !["learners", "understand", "explain", "participants", "audience"].includes(word));
  for (const objective of objectives) {
    const objectiveTokens = tokens(str(objective));
    const covered = units.some((unit: any) => {
      const unitText = `${str(unit.slide_goal)} ${str(unit.educational_design?.learning_objective)}`;
      return objectiveTokens.some(token => unitText.toLowerCase().includes(token));
    });
    if (!covered) issues.push({ slide: 0, field: "objective_coverage", reason: `The plan objective “${str(objective).slice(0, 100)}” is not clearly represented by a teaching unit.` });
  }
  return { complete: issues.length === 0, issues, allocatedMinutes, expectedMinutes };
}

/** Compatibility facade for earlier canonical tests and saved records. */
export function assessEducationalPlan(plan: any, slides: any[], duration: string, brief = "") {
  if (plan && plan.version === EDUCATIONAL_PLAN_VERSION) return assessEducationalWorkshop(plan, slides, duration, brief);
  const issues: Issue[] = [];
  if (!plan || !str(plan.brief_interpretation) || !str(plan.audience_needs) || !str(plan.instructional_rationale) || !str(plan.evidence_boundaries)) issues.push({ slide: 0, field: "plan", reason: "Plan context is incomplete." });
  if (!plan || !Array.isArray(plan.learning_objectives) || plan.learning_objectives.length < 2) issues.push({ slide: 0, field: "learning_objectives", reason: "At least two objectives are required." });
  const allocatedMinutes = slides.reduce((n, s) => n + (Number(s?.educational_design?.private_guidance?.timing?.total) || 0), 0);
  const expectedMinutes = parseWorkshopMinutes(duration);
  slides.forEach((s: any, i: number) => {
    const d = record(s.educational_design), g = record(d.private_guidance), timing = record(g.timing), composition = record(d.composition);
    const add = (field: string, reason: string) => issues.push({ slide: i + 1, field, reason });
    if (/generic slide|works for every audience|universal example/i.test(str(d.commissioning_rationale))) add("commissioning_rationale", "Use brief-specific rationale.");
    if (/prevent|cure|guarantee|proven to/i.test([d.teaching_approach, d.practical_skill, g.teaching_script].join(" "))) add("claims", "Remove unsupported efficacy claims.");
    if (/busy artwork|overlays busy|no safe area/i.test(str(composition.text_safe_area))) add("composition", "Provide a clear editable-text area.");
    const total = Number(timing.total), parts = Number(timing.teaching) + Number(timing.participation) + Number(timing.discussion);
    if (!total || Math.abs(total - parts) > 0.01) add("timing", "Timing components must sum to the unit total.");
    issues.push(...assessTeachingUnit({ ...s, unit_number: i + 1 }, brief).issues);
  });
  if (expectedMinutes && Math.abs(allocatedMinutes - expectedMinutes) > 1) issues.push({ slide: 0, field: "timing", reason: "Unit allocations do not match the workshop duration." });
  return { complete: issues.length === 0, issues, allocatedMinutes, expectedMinutes };
}
