import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
function loadTs(file) {
  const output = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", output)(require, mod, mod.exports);
  return mod.exports;
}
const education = loadTs(path.resolve("lib/presentationCanonical/educationalPlan.ts"));
const generation = loadTs(path.resolve("lib/presentationCanonical/generation.ts"));

test("explicit slide counts from the commission reach the structured plan range", () => {
  assert.deepEqual(generation.requestedSlideCountRangeFromBrief("Create a complete 60-minute workshop with 6–8 distinct teaching units."), { minimum: 6, maximum: 8 });
  assert.deepEqual(generation.requestedSlideCountRangeFromBrief("Use 6 to 8 slides for this intervention."), { minimum: 6, maximum: 8 });
  assert.equal(generation.requestedSlideCountRangeFromBrief("A 60-minute workshop with useful activities."), null);
  assert.equal(generation.requestedSlideCountRangeFromBrief("Create 2–3 slides."), null);
});

const plan = {
  version: "root-educational-plan/2",
  brief_interpretation: "Hotel supervisors report disrupted breaks and variable guest demand as employer context, not measured outcomes.",
  audience_needs: "Learners need plain explanations and practical ways to discuss shift recovery within local procedures.",
  instructional_rationale: "Scenario comparison and optional paired practice suit the audience's beginner knowledge and commissioned goals.",
  evidence_boundaries: "No employee-level records or measured workforce findings were supplied; scenarios are fictional.",
  learning_objectives: ["Recognise how guest demand affects recovery choices", "Identify a specific hotel recovery choice"],
  units: Array.from({ length: 4 }, (_, i) => ({ unit_number: i + 1, purpose: `Purpose ${i + 1}`, learning_objective: `Learners can identify hotel recovery choice ${i + 1}`, approach: "Use a fictional hotel case and compare options.", rationale: "Responds to the commissioning context.", activity_type: i === 2 ? "practice" : "discussion", minutes: 15 })),
};

function unit(index) {
  return {
    unit_number: index, slide_title: `Hotel learning ${index}`, slide_goal: `Learners can identify a specific hotel recovery choice ${index}`,
    bullets: [`A useful teaching point for hotel teams ${index}`], audience_prompt: "Which detail would you check first?", layout: index === 1 ? "hero" : "framework",
    visual_direction: "Editorial hotel scene with negative space for text", image_prompt: "Fictional hotel team reviewing a shift situation; no lettering.", artwork_alt: "A hotel team reviewing shift information.",
    educational_design: {
      learning_objective: `Learners can identify a specific hotel recovery choice ${index}`, commissioning_rationale: "This unit responds to disrupted breaks and guest demand in the fictional brief.",
      teaching_approach: "Compare a short fictional shift scenario and discuss the available choices.", key_concepts: ["recovery", "workload"], practical_skill: "Identify a practical next conversation.",
      workplace_examples: ["In a fictional hotel, a late guest request arrives just as a colleague is due to take a planned break."],
      activity: { type: "discussion", purpose: "Apply the concept", instructions: "Invite pairs to compare two reasonable options and identify what they would need to check.", debrief: "Ask for one distinction and recap the decision point." },
      artwork_direction: "An editorial illustration showing a real hotel work setting and the specific learning action.",
      composition: { artwork_placement: "panel", text_safe_area: "Keep editable text in a clear left column.", contrast_treatment: "Use a solid paper text field with readable ink contrast." },
      private_guidance: { teaching_script: "Let's look at this fictional hotel moment. A guest request arrives during a busy shift, while a colleague is due a break. The point is not that one answer always fits. First notice what is known, then check what the team can safely and fairly do within its local process. For example, a supervisor might clarify who is available before agreeing a change. What matters is making the choice visible and avoiding assumptions about an individual colleague. In plain terms, recovery means a chance to step away from demands and regain attention; it is influenced by what is happening around someone. The same late request may affect two roles differently. Before suggesting a solution, check what is already agreed and who can make the decision. There may be no perfect option when staffing is tight, so describe the trade-off honestly. The learning point is to notice the pressure, check the available information and choose the next conversation. We will compare options together.", background_knowledge: "Recovery means time away from work demands; it is affected by context and cannot be inferred from a single event.", facilitation: "Introduce the fictional case, give pairs two minutes to compare choices, invite optional responses, then recap the practical question.", discussion: { question: "What information would help before deciding?", likely_response: "People may mention staffing, urgency or existing break arrangements.", follow_up: "Which local procedure or conversation would clarify that?" }, timing: { total: 15, teaching: 2, participation: 10, discussion: 3 }, transition: "We have compared the situation; next we will use the idea in a different hotel context.", safeguards: "Keep the example fictional, do not ask for personal health disclosure, and refer policy or safety questions to local procedures." },
    },
  };
}

test("staged plan checks compact progression and duration without prescribing a sequence", () => {
  const check = education.assessEducationalPlanDraft(plan, "60 minutes");
  assert.equal(check.complete, true, JSON.stringify(check.issues));
  assert.equal(plan.units.reduce((n, item) => n + item.minutes, 0), check.expectedMinutes);
});

test("unit checks are conditional and whole-workshop validation checks coverage, timing and duplicates", () => {
  const units = [1, 2, 3, 4].map(unit);
  const check = education.assessEducationalWorkshop(plan, units, "60 minutes", "Fictional hotel: disrupted breaks and variable guest demand.");
  assert.equal(check.complete, true, JSON.stringify(check.issues));
  const bad = structuredClone(units);
  bad[0].educational_design.private_guidance.teaching_script = "This is too brief.";
  bad[1].educational_design.private_guidance.safeguards = "";
  bad[2].educational_design.private_guidance.teaching_script += " This will prevent stress.";
  const rejected = education.assessEducationalWorkshop(plan, bad, "60 minutes");
  assert.equal(rejected.complete, false);
  assert.ok(rejected.issues.some(issue => issue.field === "teaching_script"));
  assert.ok(rejected.issues.some(issue => issue.field === "safeguards"));
  assert.ok(rejected.issues.some(issue => issue.field === "claims"));
});

test("Creator uses compact plan and resumable batches of at most two, and AI edits require preview", () => {
  const route = fs.readFileSync("app/api/ai/presentation-outline/route.ts", "utf8");
  const page = fs.readFileSync("app/dashboard/resources/page.tsx", "utf8");
  assert.match(route, /root_educational_plan_v2/);
  assert.match(route, /maxItems: 2/);
  assert.match(route, /canonicalStage/);
  assert.match(route, /assessEducationalWorkshop\(plan, units/);
  assert.match(route, /aim for about 75 meaningful spoken words per teaching minute/);
  assert.match(route, /legacySpeakerNotes\(unit\.educational_design\)/);
  assert.match(page, /canonicalDraftKey === generationKey \? canonicalUnitsDraft/);
  assert.match(page, /canonicalUnitRepairIssues\.filter/);
  assert.match(page, /repairIssues\s*\}/);
  assert.match(page, /Review AI proposal before applying/);
  assert.match(page, /canonicalArtworkDrafts/);
  assert.match(page, /\/api\/ai\/slide-image/);
  assert.match(page, /speakerNotes: ""/);
  assert.match(page, /canonical_ai_history/);
  assert.match(page, /Revert last accepted AI change/);
  assert.match(fs.readFileSync(".gitignore", "utf8"), /\.local-diagnostics/);
});
