import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { deflateSync, inflateRawSync } from "node:zlib";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { PDFDocument, StandardFonts } = require("pdf-lib");
function loadTs(file, cache = new Map(), mocks = {}) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const moduleRecord = { exports: {} }; cache.set(absolute, moduleRecord);
  const source = fs.readFileSync(absolute, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const localRequire = name => mocks[name] ? mocks[name] : name.startsWith(".") ? loadTs(path.resolve(path.dirname(absolute), `${name}.ts`), cache, mocks) : require(name);
  new Function("require", "module", "exports", output)(localRequire, moduleRecord, moduleRecord.exports);
  return moduleRecord.exports;
}
function zipEntry(buffer, wanted) {
  const bytes = Buffer.from(buffer); let cursor = 0;
  while (cursor + 46 <= bytes.length) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) { cursor++; continue; }
    const method = bytes.readUInt16LE(cursor + 10), compressedSize = bytes.readUInt32LE(cursor + 20);
    const nameLength = bytes.readUInt16LE(cursor + 28), extraLength = bytes.readUInt16LE(cursor + 30), commentLength = bytes.readUInt16LE(cursor + 32), localOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if (name === wanted) {
      const localName = bytes.readUInt16LE(localOffset + 26), localExtra = bytes.readUInt16LE(localOffset + 28), start = localOffset + 30 + localName + localExtra;
      const data = bytes.subarray(start, start + compressedSize); return method === 8 ? inflateRawSync(data) : data;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}
function zipNames(buffer) {
  const bytes = Buffer.from(buffer), names = []; let cursor = 0;
  while (cursor + 46 <= bytes.length) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) { cursor++; continue; }
    const n = bytes.readUInt16LE(cursor + 28), e = bytes.readUInt16LE(cursor + 30), c = bytes.readUInt16LE(cursor + 32);
    names.push(bytes.toString("utf8", cursor + 46, cursor + 46 + n)); cursor += 46 + n + e + c;
  }
  return names;
}
const modelLib = loadTs("lib/presentationCanonical/model.ts");
const exporter = loadTs("lib/presentationCanonical/exporters.server.ts", new Map(), { "server-only": {} });
function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  return (crc ^ -1) >>> 0;
}
function pngChunk(name, data) {
  const type = Buffer.from(name), size = Buffer.alloc(4), checksum = Buffer.alloc(4);
  size.writeUInt32BE(data.length); checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([size, type, data, checksum]);
}
function illustratedPng() {
  const width = 160, height = 100, rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1); rows[row] = 0;
    for (let x = 0; x < width; x++) {
      const p = row + 1 + x * 4;
      let c = [226, 237, 230, 255];
      const inCircle = (cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 < r ** 2;
      if (inCircle(49, 32, 17)) c = [44, 121, 109, 255];
      if (x > 30 && x < 68 && y > 47 && y < 94) c = [44, 121, 109, 255];
      if (inCircle(111, 40, 15)) c = [216, 120, 98, 255];
      if (x > 92 && x < 131 && y > 55 && y < 96) c = [216, 120, 98, 255];
      rows.set(c, p);
    }
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(rows)), pngChunk("IEND", Buffer.alloc(0))]).toString("base64");
}
const layouts = ["hero", "divider", "framework", "evidence", "framework", "exercise", "framework", "summary"];
const resource = { id: "synthetic-8-slide", title: "Bespoke workplace learning", resource_type: "presentation", content: {
  objective: "Practise manager responses to fictional workload concerns.", audience_takeaway: "Use a relevant, supportive first response.", presentation_style: "SUPPORTIVE, CONVERSATIONAL, PRACTICAL AND NON-CLINICAL; RESPECTFUL OF OPERATIONAL PRESSURE AND CLEAR ABOUT LOCAL ORGANISATIONAL RESPONSIBILITIES.",
  learning_objectives: ["Recognise a workload signal", "Practise a supportive conversation", "Choose an appropriate next step"],
  canonical_source_brief: { version: 1, values: { topic: "Workload and recovery", sourceReference: "SYNTHETIC-REQ-007", objective: "Practise manager response", audience: "Experienced managers", audienceKnowledgeLevel: "experienced", requirements: "Fictional aggregate workload scenario only.", intendedOutcomes: "Practice learning objective, not a claimed result." } },
  slides: layouts.map((layout, index) => ({ id: `slide-${index + 1}`, layout, slide_title: `Learning section ${index + 1}`, slide_goal: `Teach principle ${index + 1}`, bullets: [`Fictional teaching point ${index + 1}`, "Use established organisational procedures", "No employee-level evidence supplied"], speaker_notes: `Private facilitator note ${index + 1}. Timing: allow five minutes.`, audience_prompt: index === 5 ? "In pairs, practise a first response to the fictional case." : "What practical learning point will you carry forward?", active_image_source: index % 2 ? "uploaded" : "ai", uploaded_image_url: "synthetic://uploaded-art", generated_image_url: "synthetic://generated-art", creative_direction: { artwork: index === 1 ? "background" : "panel" } })),
} };

test("canonical synthetic deck exports as editable widescreen PPTX with artwork and private notes", async () => {
  const canonical = modelLib.adaptOpsResource(resource);
  const artwork = new Map(canonical.slides.map((_, index) => [index, Buffer.from(illustratedPng(), "base64")]));
  const bytes = Buffer.from(await exporter.buildCanonicalPptx(canonical, artwork));
  const names = zipNames(bytes);
  assert.ok(zipEntry(bytes, "ppt/slides/slide8.xml"));
  assert.ok(names.some(name => /^ppt\/media\/image-\d+-\d+\.png$/.test(name)), `PPTX media parts: ${names.filter(name => name.includes("media")).join(", ")}`);
  const slideXml = zipEntry(bytes, "ppt/slides/slide1.xml").toString("utf8");
  assert.match(slideXml, /Learning section 1/);
  assert.match(slideXml, /ROOT HEALTH LEARNING/);
  assert.doesNotMatch(slideXml, /SUPPORTIVE, CONVERSATIONAL/);
  assert.match(slideXml, /<a:t>/); // Text is native editable PowerPoint content.
  const notesXml = zipEntry(bytes, "ppt/notesSlides/notesSlide1.xml").toString("utf8");
  assert.match(notesXml, /Private facilitator note 1/);
  assert.doesNotMatch(notesXml, /SYNTHETIC-REQ-007/);
  const qaDir = process.env.PRESENTATION_QA_DIR;
  if (qaDir) { fs.mkdirSync(qaDir, { recursive: true }); fs.writeFileSync(path.join(qaDir, "canonical-synthetic-8-slide.pptx"), bytes); }
});

test("audience PDF has eight 16:9 pages with no presenter notes or source brief", async () => {
  const canonical = modelLib.adaptOpsResource(resource);
  const audienceOnly = modelLib.audiencePresentation(canonical);
  const artwork = new Map(audienceOnly.slides.map((_, index) => [index, Buffer.from(illustratedPng(), "base64")]));
  const bytes = await exporter.buildCanonicalPdf(audienceOnly, artwork);
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 8);
  for (const page of pdf.getPages()) assert.deepEqual(page.getSize(), { width: 960, height: 540 });
  const publicJson = JSON.stringify(audienceOnly);
  assert.doesNotMatch(publicJson, /Private facilitator note|SYNTHETIC-REQ-007|intendedOutcomes/);
  assert.match(publicJson, /Fictional teaching point/);
  const qaDir = process.env.PRESENTATION_QA_DIR;
  if (qaDir) { fs.mkdirSync(qaDir, { recursive: true }); fs.writeFileSync(path.join(qaDir, "canonical-synthetic-8-slide.pdf"), bytes); }
});

test("PDF text fitting uses embedded font widths and stays inside the allocated box", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const text = "During a busy check-in, explain the next safe action clearly, confirm who owns it, and leave room for questions from the team.";
  const fit = exporter.fitPdfText(text, font, 232, 62, 22, 12, 1.2);
  assert.ok(fit.height <= 62);
  assert.ok(fit.lines.length > 2);
  for (const line of fit.lines) assert.ok(font.widthOfTextAtSize(line, fit.fontSize) <= 232, `line exceeds text width: ${line}`);
  const stressText = Array.from({ length: 25 }, () => text).join(" ");
  assert.throws(() => exporter.fitPdfText(stressText, font, 180, 32, 14, 12, 1.2), /does not fit/);
});

test("exercise export measures long prompts and retains every case without collisions", async () => {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const prompt = "Choose one of the three fictional hotel situations. Decide what the person should do next, who should take responsibility, and which local procedure they should check if the correct route is unclear.";
  const cases = [
    "A guest interaction has become unsafe and the receptionist needs a supervisor now.",
    "A team member has missed a break because the lobby stayed busy and cover is not yet confirmed.",
    "A late finish has left a short recovery period before the next early shift and the rota lead needs to review options.",
  ];
  const fit = exporter.fitExerciseLayout(prompt, cases, font, 530, 285, bold);
  assert.equal(fit.lines.length, cases.length, "all supplied cases must be laid out");
  assert.ok(fit.totalHeight <= 285, "measured prompt and cases must fit above the footer");
  assert.ok(fit.promptSize >= 15, "prompt remains at or above the readable floor");
  assert.ok(fit.listSize >= 12, "case text remains at or above the readable floor");
  assert.deepEqual(fit.promptLines, exporter.wrapPdfText(prompt, bold, fit.promptSize, 530 - 36), "prompt wrapping must use the bold font used by the PDF renderer");
});

test("PPTX exercise includes all audience cases and keeps private notes only in note parts", async () => {
  const canonical = modelLib.adaptOpsResource(resource);
  const bytes = Buffer.from(await exporter.buildCanonicalPptx(canonical, new Map()));
  const slideXml = zipEntry(bytes, "ppt/slides/slide6.xml").toString("utf8");
  assert.match(slideXml, /Fictional teaching point 6/);
  assert.match(slideXml, /Use established organisational procedures/);
  assert.match(slideXml, /No employee-level evidence supplied/);
  assert.match(slideXml, /practise a first response/);
  assert.doesNotMatch(slideXml, /Private facilitator note/);
});

test("canonical image prompt leads with editorial illustration and ignores legacy photographic prompt", () => {
  const source = fs.readFileSync("app/api/ai/slide-image/route.ts", "utf8");
  assert.match(source, /MEDIUM FIRST: create a hand-painted 2D editorial illustration/);
  assert.match(source, /const existingImagePrompt = body\?\.canonicalPresentationVersion === "root-presentation\/2" \? ""/);
  assert.match(source, /Create sophisticated, art-directed editorial storytelling/);
});

test("artwork storage paths require exact project and tenant/resource ownership and reject signed or external URLs", () => {
  const storage = loadTs("lib/presentationCanonical/storage.ts");
  const base = "https://isolated.supabase.co";
  const valid = `${base}/storage/v1/object/public/resource-library-images/org-1/res-1/slides/a.png`;
  assert.equal(storage.extractCanonicalArtworkPath(valid, "org-1", "res-1", "A deck", base, "uploaded"), "org-1/res-1/slides/a.png");
  const legacySource = `${base}/storage/v1/object/public/resource-library-images/org-1/presentations/harbourlight-hotels-original/slide-3-2026-12-06T12-00-00-000Z-123e4567-e89b-42d3-a456-426614174000.png`;
  assert.equal(storage.extractCanonicalArtworkPath(legacySource, "org-1", "res-copy", "Harbourlight revised copy", base, "generated"), "org-1/presentations/harbourlight-hotels-original/slide-3-2026-12-06T12-00-00-000Z-123e4567-e89b-42d3-a456-426614174000.png");
  assert.equal(storage.extractCanonicalArtworkPath(legacySource, "org-2", "res-copy", "Harbourlight revised copy", base, "generated"), null);
  assert.equal(storage.extractCanonicalArtworkPath(`${base}/storage/v1/object/public/resource-library-images/org-2/res-1/slides/a.png`, "org-1", "res-1", "A deck", base, "uploaded"), null);
  assert.equal(storage.extractCanonicalArtworkPath(`${valid}?token=private`, "org-1", "res-1", "A deck", base, "uploaded"), null);
  assert.equal(storage.extractCanonicalArtworkPath("https://outside.example/x.png", "org-1", "res-1", "A deck", base, "uploaded"), null);
});
