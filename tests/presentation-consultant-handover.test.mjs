import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { inflateRawSync } from "node:zlib";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { PDFDocument } = require("pdf-lib");
function loadTs(file, cache = new Map(), mocks = {}) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const loadedModule = { exports: {} }; cache.set(absolute, loadedModule);
  const source = fs.readFileSync(absolute, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const localRequire = name => name in mocks ? mocks[name] : name.startsWith(".") ? loadTs(path.resolve(path.dirname(absolute), `${name}.ts`), cache, mocks) : require(name);
  new Function("require", "module", "exports", output)(localRequire, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
function zipEntries(bytes) {
  const data = Buffer.from(bytes), entries = new Map(); let offset = 0;
  while (offset + 46 <= data.length) {
    if (data.readUInt32LE(offset) !== 0x02014b50) { offset++; continue; }
    const method = data.readUInt16LE(offset + 10), compressedSize = data.readUInt32LE(offset + 20);
    const nameLength = data.readUInt16LE(offset + 28), extraLength = data.readUInt16LE(offset + 30), commentLength = data.readUInt16LE(offset + 32), localOffset = data.readUInt32LE(offset + 42);
    const name = data.toString("utf8", offset + 46, offset + 46 + nameLength);
    const localName = data.readUInt16LE(localOffset + 26), localExtra = data.readUInt16LE(localOffset + 28), start = localOffset + 30 + localName + localExtra;
    const compressed = data.subarray(start, start + compressedSize);
    entries.set(name, method === 8 ? inflateRawSync(compressed) : compressed);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const { buildConsultantHandover, consultantHandoverCounts } = loadTs("lib/presentationCanonical/consultantHandover.ts");
const { buildCanonicalHandoverPackage } = loadTs("lib/presentationCanonical/handoverPackage.server.ts", new Map(), { "server-only": {} });
const { adaptOpsResource } = loadTs("lib/presentationCanonical/model.ts");

function resource() {
  const layouts = ["hero", "evidence", "framework", "exercise", "framework", "exercise", "summary"];
  const times = [[7,3,2,2],[8,3,2,3],[10,2,6,2],[9,2,5,2],[11,3,6,2],[9,2,4,3],[6,2,3,1]];
  return { id: "synthetic-harbourlight", title: "Harbourlight Hotels — Steadier Shifts", resource_type: "presentation", content: {
    objective: "Help hotel staff practise conversations about shifts and recovery.",
    learning_objectives: ["Distinguish group patterns from individual claims", "Practise a suitable next step"],
    canonical_source_brief: { version: 1, values: {
      topic: "Harbourlight Hotels — Steadier Shifts", objective: "Help hotel supervisors and staff practise suitable next steps.",
      audience: "Beginner hotel supervisors and guest-facing staff at fictional Harbourlight Hotels.", audienceKnowledgeLevel: "beginner", instructorType: "workplace trainer", deliveryContext: "Workplace session", duration: "60 minutes",
      employerName: "Harbourlight Hotels", employerContext: "Fictional hotel context for employer proposal.",
      consultantContext: "Fictional aggregate scenario context: n=42; 59% report weekly interrupted breaks. No real people or operational data.",
      consultantRationale: "Fictional scenario indicates a workshop on shift recovery and handovers.", consultantShareApproved: true,
      deliveryArrangements: "60-minute workplace workshop; confirm venue and screen.",
      requirements: "FICTIONAL commissioning brief. Fictional aggregate scenario context: n=42; 59% report weekly interrupted breaks. Include hotel examples. No real people or operational data.",
      intendedOutcomes: "Participants practise a suitable next step; this is a teaching aim, not a proven result.", rationale: "",
    } },
    canonical_educational_plan: { version: "root-educational-plan/2", plan: { brief_interpretation: "Fictional hotel shift scenarios", audience_needs: "Beginner staff need plain language.", instructional_rationale: "Demonstrate then practise.", evidence_boundaries: "Fictional figures only; no individual outcomes.", learning_objectives: ["Distinguish group patterns", "Practise a next step"], units: [] } },
    slides: layouts.map((layout, index) => { const [total, teaching, participation, discussion] = times[index]; return {
      id: `slide-${index+1}`, layout, slide_title: `Hotel teaching unit ${index+1}`, slide_goal: `Learn concept ${index+1}`, bullets: [`Fictional hotel point ${index+1}`], audience_prompt: "Discuss the fictional situation.",
      active_image_source: "ai", generated_image_url: "", creative_direction: { artwork: "none" },
      speaker_notes: `Teaching script:\nIn this fictional hotel example, explain the useful learning point in plain language.\n\nBackground knowledge:\nA plain-English concept for a beginner.\n\nWorkplace examples:\nA fictional guest-facing situation.\n\nFacilitation:\nIntroduce the fictional case, invite a response, and close by naming the next step.\n\nQuestions and responses:\nQuestion: What could the colleague do?\nLikely response: Ask the supervisor.\nFollow-up: What needs confirming?\n\nTiming:\nTotal: ${total} min; Teaching: ${teaching} min; Participation: ${participation} min; Discussion: ${discussion} min\n\nTransition:\nNow move to the next fictional hotel situation.\n\nPresenter safeguards:\nDo not infer employee health or promise outcomes. Use local procedures.`,
      educational_design: { learning_objective: `Learn concept ${index+1}`, commissioning_rationale: "Responds to fictional guest-facing work", teaching_approach: "Short demonstration followed by practice", key_concepts: ["Use plain language"], practical_skill: "Name a next step", workplace_examples: ["A fictional hotel colleague asks for cover during a busy arrival."], activity: { type: "discussion", purpose: "Practise a next step", instructions: "Invite an optional response", debrief: "Name what needs checking" }, artwork_direction: "A specific editorial hotel illustration", composition: { artwork_placement: "none", text_safe_area: "left", contrast_treatment: "plain" }, private_guidance: { teaching_script: "In this fictional hotel example, explain the useful learning point in plain language.", background_knowledge: "A plain-English concept for a beginner.", facilitation: "Introduce the fictional case, invite a response, and close by naming the next step.", discussion: { question: "What could the colleague do?", likely_response: "Ask the supervisor.", follow_up: "What needs confirming?" }, timing: { total, teaching, participation, discussion }, transition: "Now move to the next fictional hotel situation.", safeguards: "Do not infer employee health or promise outcomes. Use local procedures." } },
    }; }),
  } };
}

test("Harbourlight handover preserves recorded context, labels fictional evidence, and creates a coherent 60-minute run sheet", () => {
  const model = adaptOpsResource(resource());
  const handover = buildConsultantHandover(model);
  assert.equal(handover.fictional, true);
  assert.match(handover.context, /Fictional aggregate scenario context/);
  assert.match(handover.evidenceStatus, /Fictional/);
  assert.match(handover.selectionRationale, /Fictional scenario indicates/);
  assert.equal(handover.audienceKnowledge, "beginner");
  assert.equal(handover.slides.length, 7);
  assert.equal(handover.plannedMinutes, 60);
  assert.equal(handover.timingCoherent, true);
  assert.equal(handover.warnings.length, 0);
  assert.match(handover.preparation.join("\n"), /confirm the applicable procedures/);
  assert.match(handover.preparation.join("\n"), /do not infer individual/);
  assert.equal(consultantHandoverCounts(handover).slides, 7);
  assert.ok(handover.slides.every(slide => slide.guidance.length === 8));
});

test("handover blocks direct employee identifiers instead of putting them in consultant materials", () => {
  const input = resource();
  input.content.canonical_source_brief.values.requirements += " Contact employee named Jamie Smith at jamie@example.test.";
  assert.throws(() => buildConsultantHandover(adaptOpsResource(input)), /blocked because.*identifying employee details/);
});

test("consultant handover requires explicit share approval and never substitutes raw private commissioning notes", () => {
  const input = resource();
  input.content.canonical_source_brief.values.consultantShareApproved = false;
  input.content.canonical_source_brief.values.requirements = "Internal HR note: a private concern that has not been approved for consultant distribution.";
  assert.throws(() => buildConsultantHandover(adaptOpsResource(input)), /explicit approval to share/);
  input.content.canonical_source_brief.values.consultantShareApproved = true;
  input.content.canonical_educational_plan.plan.evidence_boundaries = "Internal-only notes that should not be sent to consultant.";
  const handover = buildConsultantHandover(adaptOpsResource(input));
  assert.doesNotMatch(JSON.stringify(handover), /Internal HR note|private concern/);
  assert.doesNotMatch(JSON.stringify(handover), /Internal-only notes/);
});

test("consultant package contains guide, editable PPTX with private notes, audience-only 16:9 PDF, and delivery readme", async () => {
  const model = adaptOpsResource(resource());
  const files = zipEntries(await buildCanonicalHandoverPackage(model, new Map()));
  assert.equal(files.size, 4);
  const names = [...files.keys()];
  assert.ok(names.some(name => /consultant-briefing-and-guide\.pdf$/.test(name)));
  assert.ok(names.some(name => /editable-presentation\.pptx$/.test(name)));
  assert.ok(names.some(name => /audience-only-slides\.pdf$/.test(name)));
  const readme = files.get("README-delivery-instructions.txt").toString("utf8");
  assert.match(readme, /share\/project only the slideshow display/i);
  assert.match(readme, /not part of this package/i);

  const pptx = files.get(names.find(name => /editable-presentation\.pptx$/.test(name)));
  assert.match(pptx.toString("latin1"), /ppt\/notesSlides/);
  const notes = [...zipEntries(pptx).entries()].filter(([name]) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name));
  assert.equal(notes.length, 7);
  assert.match(notes[0][1].toString("utf8"), /Presenter safeguards/);
  const audiencePdf = await PDFDocument.load(files.get(names.find(name => /audience-only-slides\.pdf$/.test(name))));
  assert.equal(audiencePdf.getPageCount(), 7);
  for (const page of audiencePdf.getPages()) assert.deepEqual(page.getSize(), { width: 960, height: 540 });
  const guide = await PDFDocument.load(files.get(names.find(name => /consultant-briefing-and-guide\.pdf$/.test(name))));
  assert.ok(guide.getPageCount() >= 2);
  for (const page of guide.getPages()) assert.ok(page.getSize().width < page.getSize().height, "consultant guide uses portrait pages");
  const pptxAudienceXml = zipEntries(pptx).get("ppt/slides/slide1.xml").toString("utf8");
  assert.doesNotMatch(pptxAudienceXml, /plain-English concept for a beginner|Do not infer employee health/);
});

test("package export remains within existing tenant-authorised read-only route and rejects unsupported formats", () => {
  const route = fs.readFileSync("app/api/resources/[id]/canonical-export/route.ts", "utf8");
  assert.match(route, /withTenantRoute/);
  assert.match(route, /eq\("organisation_id", tenant\.organisationId\)/);
  assert.match(route, /format !== "package"/);
  assert.match(route, /buildCanonicalHandoverPackage/);
  assert.match(route, /\{ write: false \}/);
});
