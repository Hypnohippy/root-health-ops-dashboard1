import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const source = fs.readFileSync(new URL("../lib/presentationCanonical/rootCalmAdapter.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loadDependency = createRequire(import.meta.url);
const mod = { exports: {} };
vm.runInNewContext(code, { module: mod, exports: mod.exports, require: id => id === "@/lib/creativeDirection" ? { ROOT_PRESET: { preset: "root-calm-premium", version: 1, typography: {}, palette: {}, spacing: {} } } : loadDependency(id) });
const { rootCalmSlideProps, professionalGuidanceSections } = mod.exports;

const fixture = {
  layout: "evidence",
  audience: { title: "Patterns in guest demand", purpose: "Interpret group evidence", statements: ["Late shifts report more interruptions", "This does not establish a cause"], prompt: "What context should we learn next?" },
  artwork: { url: "/private-artwork.png", source: "generated", placement: "panel", direction: "hotel shift context", alt: "Team handover" },
  presenter: { notes: "PRIVATE SCRIPT", timing: "8 minutes", objective: "Separate observation from inference", teachingDesign: {
    learningObjective: "Separate observation from inference", commissioningRationale: "", commissioningAnchor: "", teachingApproach: "Compare a signal with its limits", keyConcepts: ["association is not cause"], practicalSkill: "Ask what else may explain a pattern",
    workplaceExamples: ["A busy check-in period can coincide with, but not explain, reported fatigue."],
    activity: { type: "discussion", purpose: "Check assumptions", instructions: "Invite one alternative explanation", debrief: "Name what remains unknown" },
    artworkDirection: "", composition: { artworkPlacement: "panel", textSafeArea: "left", contrastTreatment: "paper panel" },
  privateGuidance: { teachingScript: "This group figure describes what people reported. It does not explain one person's situation. FULL NOVICE SCRIPT continues here.", backgroundKnowledge: "A group percentage summarises responses across the fictional sample; it cannot identify a cause for one individual.", facilitation: "", discussion: { question: "What else could explain this?", likelyResponse: "Shift timing", followUp: "What data would help?" }, timing: { total: 8, teaching: 4, participation: 2, discussion: 2 }, transition: "Next, consider a response", safeguards: "Do not infer individual health" },
  } },
};

test("canonical audience slide adapts to the existing Root Calm renderer without private fields", () => {
  const result = rootCalmSlideProps(fixture).slide;
  assert.equal(result.creative_direction.preset, "root-calm-premium");
  assert.equal(result.creative_direction.layout, "evidence");
  assert.equal(result.creative_direction.artwork, "panel");
  assert.equal(result.generated_image_url, "/private-artwork.png");
  assert.equal(result.active_image_source, "ai");
  assert.deepEqual(Object.keys(result).sort(), ["active_image_source", "audience_prompt", "bullets", "creative_direction", "generated_image_url", "layout", "purpose", "slide_title", "uploaded_image_url"].sort());
  assert.equal(JSON.stringify(result).includes("PRIVATE SCRIPT"), false);
  assert.equal(JSON.stringify(result).includes("FULL NOVICE SCRIPT"), false);
});

test("canonical reflection maps to Root Calm exercise and professional cues retain facilitation, timing and safeguards", () => {
  const reflection = rootCalmSlideProps({ ...fixture, layout: "reflection" }).slide;
  assert.equal(reflection.creative_direction.layout, "exercise");
  const cues = professionalGuidanceSections(fixture);
  assert.equal(JSON.stringify(cues.map(section => section.title)), JSON.stringify(["Teaching cues", "Subject essentials", "Teaching cue from the approved script", "Workplace examples", "Facilitation", "Questions", "Timing", "Transition", "Safeguards"]));
  assert.match(cues.find(section => section.title === "Subject essentials").body, /cannot identify a cause/);
  assert.match(cues.find(section => section.title === "Teaching cue from the approved script").body, /does not explain one person's situation/);
  assert.ok(cues.find(section => section.title === "Teaching cue from the approved script").body.length < fixture.presenter.teachingDesign.privateGuidance.teachingScript.length);
  assert.match(cues.find(section => section.title === "Timing").body, /8 minutes total/);
  assert.match(cues.find(section => section.title === "Safeguards").body, /Do not infer/);
  assert.equal(professionalGuidanceSections({ ...fixture, presenter: { notes: "legacy notes", teachingDesign: undefined } }), null);
});
