import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { inflateRawSync } from "node:zlib";

const require = createRequire(import.meta.url), ts = require("typescript");
const { PDFDocument } = require("pdf-lib");
function loadTs(file, cache = new Map(), mocks = {}) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const loaded = { exports: {} }; cache.set(absolute, loaded);
  const source = fs.readFileSync(absolute, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, resolveJsonModule: true } }).outputText;
  const localRequire = name => name in mocks ? mocks[name] : name.startsWith(".") ? name.endsWith(".json") ? require(path.resolve(path.dirname(absolute), name)) : loadTs(path.resolve(path.dirname(absolute), `${name}.ts`), cache, mocks) : require(name);
  new Function("require", "module", "exports", output)(localRequire, loaded, loaded.exports);
  return loaded.exports;
}
function zipEntries(bytes) {
  const data = Buffer.from(bytes), entries = new Map(); let offset = 0;
  while (offset + 46 <= data.length) {
    if (data.readUInt32LE(offset) !== 0x02014b50) { offset++; continue; }
    const method = data.readUInt16LE(offset + 10), compressedSize = data.readUInt32LE(offset + 20);
    const nameLength = data.readUInt16LE(offset + 28), extraLength = data.readUInt16LE(offset + 30), commentLength = data.readUInt16LE(offset + 32), localOffset = data.readUInt32LE(offset + 42);
    const name = data.toString("utf8", offset + 46, offset + 46 + nameLength), localName = data.readUInt16LE(localOffset + 26), localExtra = data.readUInt16LE(localOffset + 28), start = localOffset + 30 + localName + localExtra;
    const compressed = data.subarray(start, start + compressedSize); entries.set(name, method === 8 ? inflateRawSync(compressed) : compressed);
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const mocks = { "server-only": {} };
const modelModule = loadTs("lib/presentationCanonical/model.ts");
const { harbourlightAcceptanceRevisionModel } = loadTs("lib/presentationCanonical/harbourlightAcceptanceRevision.ts", new Map(), mocks);
const { buildEmployerProposal } = loadTs("lib/presentationCanonical/employerProposal.ts");
const { buildEmployerProposalPdf } = loadTs("lib/presentationCanonical/employerProposal.server.ts", new Map(), mocks);
const { buildCanonicalPdf, buildCanonicalPptx } = loadTs("lib/presentationCanonical/exporters.server.ts", new Map(), mocks);
const { buildCanonicalHandoverPackage } = loadTs("lib/presentationCanonical/handoverPackage.server.ts", new Map(), mocks);
const { buildConsultantHandover } = loadTs("lib/presentationCanonical/consultantHandover.ts");

function fictionalCommissionCopy() {
  const base = harbourlightAcceptanceRevisionModel("presenter");
  // Acceptance-only copy; the historical fixture/resource is never mutated or saved.
  return { ...base, source: { ...base.source, brief: { ...base.source.brief,
    employerName: "Harbourlight Hotels",
    employerContext: "Fictional commissioning context: rotating hotel shifts, unpredictable guest requests, staffing pressure, interrupted breaks and recovery between shifts.",
    consultantContext: "Fictional commissioning context approved for the consultant: rotating hotel shifts, unpredictable guest requests, staffing pressure, interrupted breaks and recovery between shifts. No real employee records or health information.",
    consultantRationale: "The fictional brief requests practical education on shift recovery and safe handovers.",
    consultantShareApproved: true,
    deliveryArrangements: "60-minute workplace workshop for hotel supervisors and guest-facing staff. Confirm venue, screen and local break-cover arrangements before delivery.",
  } } };
}
function artMap() {
  const model = fictionalCommissionCopy();
  return new Map(model.slides.map((_, index) => [index, fs.readFileSync(`public/demo/harbourlight-revision-2/slide-${index + 1}.webp`)]));
}

test("employer proposal uses confirmed employer fields and excludes private commission and presenter material", () => {
  const model = fictionalCommissionCopy(), proposal = buildEmployerProposal(model);
  assert.equal(proposal.title, "Harbourlight Hotels — Workplace Wellbeing Proposal");
  assert.equal(proposal.presentationTitle, "Harbourlight Hotels — A Steadier Shift: Stress and Recovery for Hotel Teams");
  assert.match(proposal.context, /Fictional commissioning context/);
  assert.equal(proposal.duration, "60 minutes");
  const rendered = JSON.stringify(proposal);
  assert.doesNotMatch(rendered, /sourceReference|evidenceContext|privateGuidance|speaker_notes|commissioningRationale/i);
  assert.doesNotMatch(rendered, /Safe to disclose only to the consultant|Presenter safeguards/);

  const withoutName = { ...model, source: { ...model.source, brief: { ...model.source.brief, employerName: "" } } };
  const draft = buildEmployerProposal(withoutName);
  assert.equal(draft.title, "Draft — Workplace Wellbeing Proposal");
  assert.equal(draft.nameConfirmed, false);
  assert.match(draft.presentationTitle, /^Draft —/);
});

test("consultant handover is distinctly titled and retains its private guidance", () => {
  const model = fictionalCommissionCopy(), handover = buildConsultantHandover(model);
  assert.equal(handover.title, "Harbourlight Hotels — Consultant Delivery Brief");
  assert.equal(handover.presentationTitle, "Harbourlight Hotels — A Steadier Shift: Stress and Recovery for Hotel Teams");
  assert.ok(handover.slides.every(slide => slide.guidance.some(section => section.title === "Teaching script")));
  assert.equal(handover.plannedMinutes, 60);
});

test("Harbourlight employer PDF, Root Calm audience PDF, editable PPTX and consultant package remain separated and branded", async () => {
  const model = fictionalCommissionCopy(), images = artMap(), audience = modelModule.audiencePresentation(model);
  const [proposalBytes, audienceBytes, pptxBytes, packageBytes] = await Promise.all([
    buildEmployerProposalPdf(model), buildCanonicalPdf(audience, images), buildCanonicalPptx(model, images), buildCanonicalHandoverPackage(model, images),
  ]);
  const proposalPdf = await PDFDocument.load(proposalBytes), audiencePdf = await PDFDocument.load(audienceBytes);
  assert.ok(proposalPdf.getPageCount() >= 1);
  assert.equal(audiencePdf.getPageCount(), 8);
  for (const page of audiencePdf.getPages()) assert.deepEqual(page.getSize(), { width: 960, height: 540 });
  const pdfSource = audienceBytes.toString("latin1");
  assert.ok((pdfSource.match(/\/Subtype \/Image/g) || []).length >= 8, "each slide artwork is embedded in the PDF");
  assert.doesNotMatch(JSON.stringify(audience), /teachingScript|speaker_notes|Presenter safeguards|Commissioner|employerContext/);
  assert.match(JSON.stringify(audience), /Harbourlight Hotels/);

  const pptx = zipEntries(pptxBytes), slideXml = pptx.get("ppt/slides/slide1.xml").toString("utf8");
  assert.match(slideXml, /ROOT HEALTH LEARNING.*Harbourlight Hotels/);
  assert.match(slideXml, /<a:t>/, "audience text remains editable PowerPoint text");
  assert.ok([...pptx.keys()].filter(name => /^ppt\/media\/image/.test(name)).length >= 8, "PowerPoint embeds slide artwork");
  assert.equal([...pptx.keys()].filter(name => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(name)).length, 8, "PowerPoint retains private notes per slide");
  const firstSlideNotes = pptx.get("ppt/notesSlides/notesSlide1.xml").toString("utf8");
  assert.match(firstSlideNotes, /Presenter safeguards|Teaching script/);
  assert.doesNotMatch(slideXml, /Presenter safeguards|Teaching script/);

  const files = zipEntries(packageBytes);
  assert.equal(files.size, 4);
  assert.ok([...files.keys()].some(name => name.startsWith("01-harbourlight-hotels-a-steadier-shift") && name.endsWith("consultant-briefing-and-guide.pdf")));
  assert.ok([...files.keys()].some(name => name.endsWith("editable-presentation.pptx")));
  assert.ok([...files.keys()].some(name => name.endsWith("audience-only-slides.pdf")));
  assert.doesNotMatch([...files.keys()].join("\n"), /employer-proposal/);
  const readme = files.get("README-delivery-instructions.txt").toString("utf8");
  assert.match(readme, /Consultant delivery package/);

  const outputDir = process.env.PRESENTATION_QA_DIR;
  if (outputDir) {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, "harbourlight-employer-proposal.pdf"), proposalBytes);
    fs.writeFileSync(path.join(outputDir, "harbourlight-root-calm-audience.pdf"), audienceBytes);
    fs.writeFileSync(path.join(outputDir, "harbourlight-editable-powerpoint.pptx"), pptxBytes);
    fs.writeFileSync(path.join(outputDir, "harbourlight-consultant-handover.zip"), packageBytes);
  }
});

test("authenticated export offers employer proposal without widening tenant access", () => {
  const route = fs.readFileSync("app/api/resources/[id]/canonical-export/route.ts", "utf8");
  assert.match(route, /withTenantRoute/);
  assert.match(route, /eq\("organisation_id", tenant\.organisationId\)/);
  assert.match(route, /format !== "employer-proposal"/);
  assert.match(route, /buildEmployerProposalPdf/);
  assert.match(route, /format !== "employer-proposal" && index < model\.slides\.length/);
});
