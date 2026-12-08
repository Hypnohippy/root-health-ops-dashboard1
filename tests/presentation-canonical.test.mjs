import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
function loadTs(relativePath, cache = new Map(), mocks = {}) {
  const file = path.resolve(relativePath);
  if (cache.has(file)) return cache.get(file).exports;
  const moduleRecord = { exports: {} }; cache.set(file, moduleRecord);
  const source = fs.readFileSync(file, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const localRequire = (name) => mocks[name] ? mocks[name] : name.startsWith(".") ? loadTs(path.resolve(path.dirname(file), `${name}.ts`), cache, mocks) : require(name);
  new Function("require", "module", "exports", output)(localRequire, moduleRecord, moduleRecord.exports);
  return moduleRecord.exports;
}

const model = loadTs("lib/presentationCanonical/model.ts");
const generation = loadTs("lib/presentationCanonical/generation.ts");

function legacyResource() {
  return {
    id: "synthetic-resource-1", title: "Recovery at Work", resource_type: "presentation",
    content: {
      objective: "Help managers discuss recovery without blame.",
      audience_takeaway: "Small team routines can make recovery easier to discuss.",
      learning_objectives: ["Recognise recovery barriers", "Practise a supportive conversation"],
      slides: [{ id: "s1", slide_title: "Recovery", slide_goal: "Explain recovery", bullets: ["Rest matters"], speaker_notes: "Private facilitation cue", audience_prompt: "What helps?", active_image_source: "ai", generated_image_url: "https://assets.example/synthetic.png", visual_direction: "Soft layered illustration", creative_direction: { artwork: "panel", layout: "hero" } }],
    },
  };
}

test("same topic receives materially different commissioning context for two synthetic organisations", () => {
  const harbour = generation.canonicalTeachingContext({ topic: "Recovery at work", objective: "Improve daily recovery", audience: "shift supervisors", audienceKnowledgeLevel: "beginner", instructorType: "Root educator", learnerAudience: "front-line teams", deliveryContext: "in-person", duration: "60 minutes", requirements: "Harbour Studio reports rotating shifts and short recovery windows; use shift handover and break-planning practice." });
  const willow = generation.canonicalTeachingContext({ topic: "Recovery at work", objective: "Support psychologically safe recovery", audience: "care managers", audienceKnowledgeLevel: "experienced", instructorType: "consultant", learnerAudience: "team leaders", deliveryContext: "online", duration: "90 minutes", requirements: "Willow Care reports management pressure and reluctance to raise workload concerns; use a manager response case and a low-risk escalation exercise." });
  assert.match(harbour, /rotating shifts and short recovery windows/);
  assert.match(harbour, /shift handover and break-planning practice/);
  assert.match(willow, /management pressure and reluctance to raise workload concerns/);
  assert.match(willow, /manager response case/);
  assert.notEqual(harbour, willow);
  assert.match(harbour, /Assume little prior knowledge/);
  assert.match(willow, /nuanced workplace scenarios/);
});

test("beginner, experienced and instructor modes shape teaching, not only headings", () => {
  const base = { topic: "Sleep and recovery", objective: "Explore routines", audience: "workplace teams", instructorType: "educator", learnerAudience: "staff", deliveryContext: "workshop", duration: "60 minutes", requirements: "Use only aggregate context." };
  const prompts = ["beginner", "experienced", "instructor"].map(audienceKnowledgeLevel => generation.canonicalTeachingContext({ ...base, audienceKnowledgeLevel }));
  assert.match(prompts[0], /define terms, use familiar examples/);
  assert.match(prompts[1], /compare response options, surface trade-offs/);
  assert.match(prompts[2], /teach-back, adaptation choices, facilitator decision points/);
  assert.equal(new Set(prompts).size, 3);
});

test("canonical teaching stays in Ops delivery scope and leaves intervention evaluation to V2", () => {
  const prompt = generation.canonicalTeachingContext({ topic: "Workload", objective: "Teach supportive conversations", audience: "managers", audienceKnowledgeLevel: "experienced", instructorType: "consultant", learnerAudience: "managers", deliveryContext: "workshop", duration: "90 minutes", requirements: "Aggregate workload themes only." });
  assert.match(prompt, /Root Health V2 owns those activities/);
  assert.match(prompt, /preserve.*intended outcomes as teaching aims only/i);
  assert.match(prompt, /never report them as achieved outcomes/i);
  assert.match(prompt, /Do not reproduce or infer identifiable employee details/);
});

test("adapter retains existing authored content without mutating a saved resource", () => {
  const resource = legacyResource();
  const original = structuredClone(resource);
  const canonical = model.adaptOpsResource(resource);
  assert.deepEqual(resource, original);
  assert.equal(canonical.source.brief.status, "legacy-partial");
  assert.equal(canonical.slides[0].artwork.source, "generated");
  assert.equal(canonical.slides[0].audience.title, "Recovery");
  assert.equal(canonical.slides[0].presenter.notes, "Private facilitation cue");
  assert.deepEqual(canonical.learningObjectives, ["Recognise recovery barriers", "Practise a supportive conversation"]);
});

test("canonical Creator layout choice is preserved and malformed canonical records avoid legacy title/index inference", () => {
  const canonical = model.adaptOpsResource({
    id: "synthetic-canonical-resource", title: "Recovery", resource_type: "presentation",
    content: {
      canonical_source_brief: { version: 1, values: { topic: "Recovery", audienceKnowledgeLevel: "beginner" } },
      slides: [
        { slide_title: "Opening", layout: "hero", bullets: ["Start here"] },
        { slide_title: "Try this activity", layout: "exercise", bullets: ["Practise"] },
        { slide_title: "Opening without a generated layout", bullets: ["Safe fallback"] },
      ],
    },
  });
  assert.deepEqual(canonical.slides.map(slide => slide.layout), ["hero", "exercise", "framework"]);
});

test("new Creator brief preserves intervention identity, V2 reference and intended outcomes privately", () => {
  const brief = model.sourceBriefFromCreator({ topic: "Northstar recovery workshop", sourceReference: "V2-REQ-SYN-014", objective: "Build manager confidence in recovery conversations", audience: "shift supervisors", audienceKnowledgeLevel: "beginner", requirements: "Use aggregate shift-recovery themes only.", intendedOutcomes: "Managers practise one supportive conversation." });
  assert.equal(brief.interventionName, "Northstar recovery workshop");
  assert.equal(brief.sourceReference, "V2-REQ-SYN-014");
  assert.equal(brief.intendedOutcomes, "Managers practise one supportive conversation.");
  const canonical = model.adaptOpsResource({ id: "r1", title: "Recovery", resource_type: "presentation", content: { objective: brief.objective, canonical_source_brief: { version: 1, values: brief }, slides: [{ slide_title: "Practice", bullets: ["Try a conversation"], speaker_notes: "Private note" }] } });
  const publicJson = JSON.stringify(model.audiencePresentation(canonical));
  assert.doesNotMatch(publicJson, /V2-REQ-SYN-014|Managers practise|Private note|sourceReference|canonical_source_brief/);
  assert.match(publicJson, /Try a conversation/);
});

test("existing audience API projection strips private brief, source reference and speaker guidance", () => {
  const audienceHelpers = loadTs("lib/presentationAudience.ts", new Map(), { "@/lib/creativeDirection": { creativeDirection: () => null } });
  const responseResource = audienceHelpers.audienceResource({ id: "r", title: "Recovery", resource_type: "presentation", organisation_id: "org", content: { canonical_source_brief: { version: 1, values: { sourceReference: "V2-REQ-PRIVATE", intendedOutcomes: "Private intended aim" } }, objective: "Private commissioning objective", slides: [{ slide_title: "Audience title", slide_goal: "Private slide purpose", bullets: ["Visible learning point"], speaker_notes: "Private teaching script", audience_prompt: "Discuss the scenario", generated_image_url: "https://art.example/x.png", active_image_source: "ai" }] } });
  const json = JSON.stringify(responseResource);
  assert.match(json, /Audience title|Visible learning point|Discuss the scenario/);
  assert.doesNotMatch(json, /V2-REQ-PRIVATE|Private intended aim|Private commissioning objective|Private slide purpose|Private teaching script|organisation_id/);
});

test("canonical route is disabled by default and generation confirmation precedes provider call", () => {
  const page = fs.readFileSync("app/dashboard/resources/canonical/[id]/page.tsx", "utf8");
  const route = fs.readFileSync("app/api/ai/presentation-outline/route.ts", "utf8");
  assert.match(page, /NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED !== "true"/);
  assert.match(page, /notFound\(\)/);
  const guard = route.indexOf("aggregateContextConfirmed !== true");
  const provider = route.indexOf("new OpenAI");
  assert.ok(guard >= 0 && guard < provider);
  assert.match(route, /canonicalTeachingContext\(/);
});
