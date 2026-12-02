import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { inflateRawSync, inflateSync } from "node:zlib";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import ts from "typescript";
import { ids } from "./helpers/solution-brief-fixture.mjs";

const require = createRequire(import.meta.url);
function loadNative(file, cache = new Map(), mocks = {}) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const mod = { exports: {} };
  cache.set(absolute, mod);
  const source = fs.readFileSync(absolute, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const localRequire = (name) => name in mocks ? mocks[name] : name === "@/lib/presentationAudience" ? loadNative("lib/presentationAudience.ts", cache, mocks) : name === "@/lib/creativeDirection" ? loadNative("lib/creativeDirection.ts", cache, mocks) : name === "@/lib/presentationExportFonts.server" ? loadNative("lib/presentationExportFonts.server.ts", cache, mocks) : name === "@/lib/presentationExport.server" ? loadNative("lib/presentationExport.server.ts", cache, mocks) : require(name);
  new Function("require", "module", "exports", output)(localRequire, mod, mod.exports);
  return mod.exports;
}
const exporter = loadNative("lib/presentationExport.server.ts");

function zipEntry(buffer, wanted) {
  const bytes = Buffer.from(buffer);
  let cursor = 0;
  while (cursor + 46 <= bytes.length) {
    const signature = bytes.readUInt32LE(cursor);
    if (signature !== 0x02014b50) { cursor++; continue; }
    const method = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if (name === wanted) {
      const localName = bytes.readUInt16LE(localOffset + 26);
      const localExtra = bytes.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localName + localExtra;
      const data = bytes.subarray(start, start + compressedSize);
      return method === 8 ? inflateRawSync(data) : data;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}
function zipNames(buffer) {
  const bytes = Buffer.from(buffer), names = [];
  let cursor = 0;
  while (cursor + 46 <= bytes.length) {
    if (bytes.readUInt32LE(cursor) !== 0x02014b50) { cursor++; continue; }
    const nameLength = bytes.readUInt16LE(cursor + 28), extraLength = bytes.readUInt16LE(cursor + 30), commentLength = bytes.readUInt16LE(cursor + 32);
    names.push(bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}
function pdfPageContent(pdf, pageIndex) {
  const contents = pdf.getPage(pageIndex).node.Contents();
  const streams = contents?.asArray ? contents.asArray() : [contents];
  return streams.map((ref) => {
    const bytes = pdf.context.lookup(ref).getContents();
    try { return inflateSync(bytes).toString("latin1"); } catch { return Buffer.from(bytes).toString("latin1"); }
  }).join("\n");
}

function deck(duration, variant) {
  const layouts = ["hero", "divider", "framework", "evidence", "framework", "exercise", "reflection", "summary"];
  return {
    title: `${duration} minute workplace practice`,
    content: {
      duration: `${duration} minutes`,
      objective: "Help a team agree useful next steps.",
      audience: "Managers and workplace teams",
      slides: layouts.map((layout, index) => ({
        slide_title: `${variant} ${layout} ${index + 1}`,
        layout,
        bullets: index === 5 ? ["Identify one practical action", "Agree when to review it"] : [`Grounded learning point ${index + 1}`, "Use the relevant organisational process"],
        audience_prompt: index === 5 ? "What is one step you can try this week?" : index === 7 ? "Take one idea into your next team conversation." : "",
        speaker_notes: `Script: Explain the point ${index + 1}.\nFacilitation: Invite a short discussion.\nTransition: Connect to the next slide.\nTiming: ${duration === 60 ? "Allow 5 minutes" : "Allow 10 minutes"}.`,
        internal_notes: "DO NOT EXPORT INTERNAL NOTES",
        creative_direction: { preset: "root-calm-premium", version: 1, layout, artwork: index === 0 ? "panel" : "none", focal: variant === "60" ? "left" : "right", contrast: layout === "hero" ? "dark" : "light" },
        active_image_source: index === 0 ? "upload" : "",
        uploaded_image_url: index === 0 ? "https://isolated.example/art.png" : "",
      })),
    },
  };
}

test("60-minute export creates editable widescreen slides, artwork and complete speaker notes", async () => {
  const image = await sharp({ create: { width: 80, height: 60, channels: 3, background: { r: 45, g: 120, b: 90 } } }).png().toBuffer();
  const input = { ...deck(60, "60"), artwork: { 0: await exporter.normalizeArtwork(image, "left", true) } };
  const pptx = await exporter.buildEditablePptx(input);
  const slideXml = zipEntry(pptx, "ppt/slides/slide1.xml").toString("utf8");
  const notesXml = zipEntry(pptx, "ppt/notesSlides/notesSlide1.xml").toString("utf8");
  const core = zipEntry(pptx, "docProps/core.xml").toString("utf8");
  assert.ok(zipEntry(pptx, "ppt/slides/slide8.xml"));
  assert.ok(zipNames(pptx).some((name) => /^ppt\/media\/image.*\.png$/.test(name)));
  assert.match(slideXml, /60 hero 1/);
  assert.match(slideXml, /sp>/); // Native editable text shapes, not flattened slide images.
  assert.match(notesXml, /60 minutes|60 minutes/);
  assert.match(notesXml, /Facilitator delivery guidance/);
  assert.match(notesXml, /Allow 5 minutes/);
  assert.match(core, /60 minutes/);
  assert.doesNotMatch(notesXml, /DO NOT EXPORT INTERNAL NOTES/);
  const pdfBytes = await exporter.buildSlidePdf(input);
  if (process.env.PRESENTATION_EXPORT_QA_DIR) {
    fs.mkdirSync(process.env.PRESENTATION_EXPORT_QA_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.PRESENTATION_EXPORT_QA_DIR, "presentation-60.pdf"), pdfBytes);
  }
  const pdf = await PDFDocument.load(pdfBytes);
  assert.equal(pdf.getPageCount(), 8);
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 960, height: 540 });
});

test("120-minute export preserves varied layouts, artwork, exercises and long-session presenter notes", async () => {
  const image = await sharp({ create: { width: 100, height: 100, channels: 3, background: { r: 190, g: 130, b: 70 } } }).png().toBuffer();
  const input = { ...deck(120, "120"), artwork: { 0: await exporter.normalizeArtwork(image, "right", false) } };
  const pptx = await exporter.buildEditablePptx(input);
  const notes = zipEntry(pptx, "ppt/notesSlides/notesSlide6.xml").toString("utf8");
  const exercise = zipEntry(pptx, "ppt/slides/slide6.xml").toString("utf8");
  assert.match(notes, /Allow 10 minutes/);
  assert.match(notes, /in person or online/);
  assert.match(exercise, /What is one step you can try this week/);
  const pdfBytes = await exporter.buildSlidePdf(input);
  if (process.env.PRESENTATION_EXPORT_QA_DIR) {
    fs.mkdirSync(process.env.PRESENTATION_EXPORT_QA_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.PRESENTATION_EXPORT_QA_DIR, "presentation-120.pdf"), pdfBytes);
  }
  const pdf = await PDFDocument.load(pdfBytes);
  assert.equal(pdf.getPageCount(), 8);
  assert.deepEqual(pdf.getPage(7).getSize(), { width: 960, height: 540 });
  assert.equal(exporter.safePresentationFilename("Workplace / Practice & Care", "pptx"), "workplace-practice-care.pptx");
});

test("90-minute duration is retained in the presentation metadata and facilitator notes", async () => {
  const input = { ...deck(90, "90"), artwork: {} };
  const pptx = await exporter.buildEditablePptx(input);
  const core = zipEntry(pptx, "docProps/core.xml").toString("utf8");
  const notes = zipEntry(pptx, "ppt/notesSlides/notesSlide1.xml").toString("utf8");
  assert.match(core, /90 minutes/);
  assert.match(notes, /90 minutes/);
});

test("artwork resolution is pinned to same-origin tenant storage and rejects cross-tenant, remote and signed URLs", () => {
  const base = "https://isolated.example";
  const own = `${base}/storage/v1/object/public/resource-library-images/${ids.org}/${ids.request}/uploaded-artwork/slide.png`;
  assert.equal(exporter.extractTenantStoragePath(own, ids.org, ids.request, base), `${ids.org}/${ids.request}/uploaded-artwork/slide.png`);
  assert.equal(exporter.extractTenantStoragePath(`${base}/storage/v1/object/public/resource-library-images/${ids.other}/${ids.foreign}/slide.png`, ids.org, ids.request, base), null);
  assert.equal(exporter.extractTenantStoragePath("https://attacker.example/image.png", ids.org, ids.request, base), null);
  assert.equal(exporter.extractTenantStoragePath(`${own}?token=private`, ids.org, ids.request, base), null);
  assert.equal(exporter.extractTenantStoragePath(`${base}/storage/v1/object/public/resource-library-images/uploaded-slide-art/${ids.org}/${ids.request}/art.webp`, ids.org, ids.request, base), `uploaded-slide-art/${ids.org}/${ids.request}/art.webp`);
  assert.equal(exporter.extractTenantStoragePath(`${base}/storage/v1/object/public/resource-library-images/${ids.org}/presentations/session/art.png`, ids.org, ids.request, base), `${ids.org}/presentations/session/art.png`);
});

test("legacy generated artwork format is allowed only for an AI slide under its matching presentation title", () => {
  const base = "https://isolated.example";
  const file = "practice-roadmap-2026-11-19T14-32-08-417Z-123e4567-e89b-42d3-a456-426614174000.png";
  const url = `${base}/storage/v1/object/public/resource-library-images/presentations/building-your-therapy-practice/${file}`;
  const slide = { active_image_source: "ai", generated_image_url: url };
  assert.equal(exporter.extractLegacyGeneratedPresentationStoragePath(url, slide, "Building Your Therapy Practice", base), `presentations/building-your-therapy-practice/${file}`);
  assert.equal(exporter.extractLegacyGeneratedPresentationStoragePath(url, { ...slide, active_image_source: "upload" }, "Building Your Therapy Practice", base), null);
  assert.equal(exporter.extractLegacyGeneratedPresentationStoragePath(url, slide, "Different presentation", base), null);
  assert.equal(exporter.extractLegacyGeneratedPresentationStoragePath(`${url}?token=private`, { ...slide, generated_image_url: `${url}?token=private` }, "Building Your Therapy Practice", base), null);
  assert.equal(exporter.extractLegacyGeneratedPresentationStoragePath(url.replace("isolated.example", "foreign.example"), { ...slide, generated_image_url: url.replace("isolated.example", "foreign.example") }, "Building Your Therapy Practice", base), null);
  assert.equal(exporter.extractLegacyGeneratedPresentationStoragePath(url.replace(file, "practice-roadmap-image.png"), { ...slide, generated_image_url: url.replace(file, "practice-roadmap-image.png") }, "Building Your Therapy Practice", base), null);
});

test("legacy uploaded artwork format is accepted only for the exact upload slide and title", () => {
  const base = "https://isolated.example";
  const filename = "introduction-to-therapy-2026-11-19T14-32-08-417Z-123e4567-e89b-42d3-a456-426614174000.webp";
  const url = `${base}/storage/v1/object/public/resource-library-images/uploaded-artwork/building-your-therapy-practice/${filename}`;
  const slide = { slide_title: "Introduction to Therapy", active_image_source: "upload", uploaded_image_url: url };
  assert.equal(exporter.extractLegacyUploadedPresentationStoragePath(url, slide, "Building Your Therapy Practice", base), `uploaded-artwork/building-your-therapy-practice/${filename}`);
  assert.equal(exporter.extractLegacyUploadedPresentationStoragePath(url, { ...slide, active_image_source: "ai" }, "Building Your Therapy Practice", base), null);
  assert.equal(exporter.extractLegacyUploadedPresentationStoragePath(url, { ...slide, uploaded_image_url: "https://other.example/art.webp" }, "Building Your Therapy Practice", base), null);
  assert.equal(exporter.extractLegacyUploadedPresentationStoragePath(url, slide, "Different presentation", base), null);
  assert.equal(exporter.extractLegacyUploadedPresentationStoragePath(`${url}?token=private`, { ...slide, uploaded_image_url: `${url}?token=private` }, "Building Your Therapy Practice", base), null);
  assert.equal(exporter.extractLegacyUploadedPresentationStoragePath(url.replace("isolated.example", "foreign.example"), slide, "Building Your Therapy Practice", base), null);
});

test("export styling follows the audience renderer for modern and legacy artwork modes", () => {
  const modern = { layout: "framework", creative_direction: { preset: "root-calm-premium", version: 1, layout: "hero", artwork: "panel", focal: "right", contrast: "dark" } };
  assert.equal(exporter.presentationSlideExportStyle(modern, true).layout, "hero");
  assert.equal(exporter.presentationSlideExportStyle(modern, true).artworkMode, "panel");
  assert.equal(exporter.presentationSlideExportStyle({ layout: "hero", creative_direction: { preset: "old", version: 1, artwork: "panel" } }, true).artworkMode, "legacy");
  assert.equal(exporter.presentationSlideExportStyle({ layout: "hero", creative_direction: { preset: "root-calm-premium", version: 1, layout: "hero", artwork: "none" } }, true).artworkMode, "none");
  assert.equal(exporter.presentationSlideExportStyle({ layout: "unknown" }, false).layout, "framework");
});

test("eight-slide legacy artwork remains visible in editable PPTX and audience-only widescreen PDF", async () => {
  const artwork = {};
  const slides = Array.from({ length: 8 }, (_, index) => ({
    slide_title: `Therapy practice section ${index + 1}`,
    layout: index === 0 ? "hero" : "framework",
    bullets: [`Synthetic learning point ${index + 1}`, "Use an appropriate organisational process"],
    audience_prompt: index === 7 ? "What will you take into practice?" : "",
    speaker_notes: `PRIVATE FACILITATOR NOTE ${index + 1}`,
    active_image_source: index % 2 ? "upload" : "ai",
    ...(index === 1 ? { creative_direction: { preset: "root-calm-premium", version: 1, layout: "framework", artwork: "panel", focal: "right", contrast: "light" } } : {}),
    ...(index === 2 ? { creative_direction: { preset: "root-calm-premium", version: 1, layout: "framework", artwork: "background", focal: "left", contrast: "light" } } : {}),
    ...(index === 3 ? { creative_direction: { preset: "root-calm-premium", version: 1, layout: "framework", artwork: "none", focal: "center", contrast: "light" } } : {}),
  }));
  const input = { title: "Building Your Therapy Practice", content: { duration: "60 minutes", slides }, artwork };
  for (let index = 0; index < slides.length; index++) {
    const color = { r: 35 + index * 20, g: 90 + index * 12, b: 110 + index * 10 };
    artwork[index] = await exporter.normalizeArtwork(await sharp({ create: { width: 80, height: 60, channels: 3, background: color } }).png().toBuffer(), "center", false);
  }

  const pptx = await exporter.buildEditablePptx(input);
  const pptNames = zipNames(pptx);
  const media = pptNames.filter((name) => /^ppt\/media\/image.*\.png$/.test(name));
  assert.equal(media.length, 7); // Seven visible images; the explicitly disabled eighth image stays absent.
  const slideOne = zipEntry(pptx, "ppt/slides/slide1.xml").toString("utf8");
  assert.match(slideOne, /<p:pic>/);
  assert.match(slideOne, /<a:off x="0" y="0"/);
  assert.match(slideOne, /<a:alpha/); // artwork wash matches the legacy audience renderer's 12% image opacity.
  assert.match(slideOne, /Therapy practice section 1/); // Text remains native/editable.
  const panelSlide = zipEntry(pptx, "ppt/slides/slide2.xml").toString("utf8");
  assert.match(panelSlide, /<p:pic>[\s\S]*?<a:off x="7955280" y="502920"/); // panel position
  const panelBullet = [...panelSlide.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((match) => match[0]).find((shape) => shape.includes("Synthetic learning point 2"));
  assert.ok(panelBullet, "panel slide retains its editable bullet text");
  const bulletBox = panelBullet.match(/<a:xfrm[^>]*>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/);
  assert.ok(bulletBox, "panel bullet has a measurable editable text box");
  assert.ok(Number(bulletBox[1]) + Number(bulletBox[3]) <= 7955280, "panel bullet remains left of the artwork boundary");
  assert.match(zipEntry(pptx, "ppt/slides/slide3.xml").toString("utf8"), /<p:pic>[\s\S]*?<a:off x="0" y="0"/); // modern background
  assert.doesNotMatch(zipEntry(pptx, "ppt/slides/slide4.xml").toString("utf8"), /<p:pic>/); // explicit artwork=none
  assert.match(zipEntry(pptx, "ppt/notesSlides/notesSlide1.xml").toString("utf8"), /PRIVATE FACILITATOR NOTE 1/);

  const pdfBytes = await exporter.buildSlidePdf(input);
  const pdf = await PDFDocument.load(pdfBytes);
  assert.equal(pdf.getPageCount(), 8);
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 960, height: 540 });
  assert.ok((pdfBytes.toString("latin1").match(/\/Subtype \/Image/g) || []).length >= 7, "visible artwork modes are embedded in the PDF");
  assert.match(pdfPageContent(pdf, 1), /610\s+52\s+298\s+430\s+re\s+W\s+n/, "panel artwork is clipped to its panel before text is drawn");
  assert.doesNotMatch(pdfBytes.toString("latin1"), /PRIVATE FACILITATOR NOTE 1/);
});

test("export API keeps resource lookup inside authenticated tenant scope and distinguishes actual slide PDF from summary PDF", async () => {
  const calls = [];
  const safeContent = deck(60, "fixture").content;
  safeContent.slides[0].active_image_source = "";
  safeContent.slides[0].uploaded_image_url = "";
  const resource = { id: ids.request, organisation_id: ids.org, title: "Controlled deck", resource_type: "presentation", content: safeContent };
  const query = { select(value) { calls.push(["select", value]); return query; }, eq(key, value) { calls.push(["eq", key, value]); return query; }, async maybeSingle() { return { data: resource, error: null }; } };
  const supabaseAdmin = { from(name) { calls.push(["from", name]); return query; }, storage: { from() { throw new Error("No artwork expected in this test"); } } };
  const mocks = {
    "next/server": { NextRequest: Request, NextResponse: class extends Response { static json(body, init) { return Response.json(body, init); } } },
    "@/lib/tenantRoute.server": { withTenantRoute: (handler) => (req) => handler(req, { organisationId: ids.org, userId: ids.user, role: "owner" }) },
    "@/lib/supabaseAdmin": { supabaseAdmin },
  };
  const route = loadNative("app/api/resources/[id]/export/route.ts", new Map(), mocks);
  const req = new Request(`http://localhost/api/resources/${ids.request}/export?format=pdf`);
  req.nextUrl = new URL(req.url);
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://isolated.example";
  const response = await route.GET(req);
  if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
  assert.equal(response.status, 200);
  assert.ok(response.body instanceof ReadableStream);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.ok(calls.some((call) => call[0] === "eq" && call[1] === "organisation_id" && call[2] === ids.org));
  const pdf = await PDFDocument.load(await response.arrayBuffer());
  assert.equal(pdf.getPageCount(), 8);
});

test("legacy Building Your Therapy Practice artwork exports to both PPTX and slide PDF only when its reference is tenant-exclusive", async () => {
  const base = "https://isolated.example";
  const image = await sharp({ create: { width: 80, height: 60, channels: 3, background: { r: 45, g: 120, b: 90 } } }).png().toBuffer();
  const filename = "practice-roadmap-2026-11-19T14-32-08-417Z-123e4567-e89b-42d3-a456-426614174000.png";
  const imageUrl = `${base}/storage/v1/object/public/resource-library-images/presentations/building-your-therapy-practice/${filename}`;
  const resource = { id: ids.request, organisation_id: ids.org, title: "Building Your Therapy Practice", resource_type: "presentation", content: deck(60, "Practice").content };
  resource.content.slides[0].active_image_source = "ai";
  resource.content.slides[0].generated_image_url = imageUrl;

  async function invoke(format, { crossOrganisationReference = false } = {}) {
    let downloads = 0;
    const calls = [];
    const mocks = {
      "next/server": { NextRequest: Request, NextResponse: class extends Response { static json(body, init) { return Response.json(body, init); } } },
      "@/lib/tenantRoute.server": { withTenantRoute: (handler) => (req) => handler(req, { organisationId: ids.org, userId: ids.user, role: "owner" }) },
      "@/lib/supabaseAdmin": {
        supabaseAdmin: {
          from(name) {
            calls.push(["from", name]);
            const query = { countMode: false, organisationFilter: false, select(_value, options) { this.countMode = Boolean(options?.head); return this; }, eq(key, value) { if (key === "organisation_id" && value === ids.org) this.organisationFilter = true; return this; }, contains(_column, filter) { calls.push(["contains", filter]); return this; }, async maybeSingle() { return { data: resource, error: null }; }, then(resolve, reject) { const count = this.organisationFilter ? 1 : crossOrganisationReference ? 2 : 1; return Promise.resolve({ count, error: null }).then(resolve, reject); } };
            return query;
          },
          storage: { from(bucket) { assert.equal(bucket, "resource-library-images"); return { async download(pathname) { downloads++; assert.equal(pathname, `presentations/building-your-therapy-practice/${filename}`); return { data: new Blob([image]), error: null }; } }; } },
        },
      },
    };
    const route = loadNative("app/api/resources/[id]/export/route.ts", new Map(), mocks);
    const request = new Request(`http://localhost/api/resources/${ids.request}/export?format=${format}`);
    request.nextUrl = new URL(request.url);
    const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = base;
    try { return { response: await route.GET(request), downloads, calls }; }
    finally { if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl; }
  }

  for (const format of ["pptx", "pdf"]) {
    const { response, downloads } = await invoke(format);
    assert.equal(response.status, 200);
    assert.equal(downloads, 1);
    if (format === "pdf") {
      assert.equal(response.headers.get("content-type"), "application/pdf");
      assert.equal((await PDFDocument.load(await response.arrayBuffer())).getPageCount(), 8);
    } else {
      assert.equal(response.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.ok(zipEntry(bytes, "ppt/slides/slide1.xml"));
      assert.ok(zipNames(bytes).some((name) => /^ppt\/media\/image.*\.png$/.test(name)));
    }
  }

  const { response, downloads } = await invoke("pdf", { crossOrganisationReference: true });
  assert.equal(response.status, 400);
  assert.equal(downloads, 0);
});

test("legacy uploaded Building Your Therapy Practice artwork is exported only after tenant-exclusive reference verification", async () => {
  const base = "https://isolated.example";
  const image = await sharp({ create: { width: 80, height: 60, channels: 3, background: { r: 40, g: 110, b: 95 } } }).png().toBuffer();
  const filename = "introduction-to-therapy-2026-11-19T14-32-08-417Z-123e4567-e89b-42d3-a456-426614174000.png";
  const imageUrl = `${base}/storage/v1/object/public/resource-library-images/uploaded-artwork/building-your-therapy-practice/${filename}`;
  const resource = { id: ids.request, organisation_id: ids.org, title: "Building Your Therapy Practice", resource_type: "presentation", content: deck(60, "Practice").content };
  resource.content.slides[0].slide_title = "Introduction to Therapy";
  resource.content.slides[0].layout = "framework";
  resource.content.slides[0].creative_direction = undefined;
  resource.content.slides[0].active_image_source = "upload";
  resource.content.slides[0].uploaded_image_url = imageUrl;

  async function invoke(crossOrganisationReference = false) {
    let downloads = 0;
    const makeQuery = () => ({ organisationFilter: false, select(_value, options) { this.countMode = Boolean(options?.head); return this; }, eq(key, value) { if (key === "organisation_id" && value === ids.org) this.organisationFilter = true; return this; }, contains() { return this; }, async maybeSingle() { return { data: resource, error: null }; }, then(resolve, reject) { return Promise.resolve({ count: this.organisationFilter ? 1 : crossOrganisationReference ? 2 : 1, error: null }).then(resolve, reject); } });
    const route = loadNative("app/api/resources/[id]/export/route.ts", new Map(), {
      "next/server": { NextRequest: Request, NextResponse: class extends Response { static json(body, init) { return Response.json(body, init); } } },
      "@/lib/tenantRoute.server": { withTenantRoute: (handler) => (req) => handler(req, { organisationId: ids.org, userId: ids.user, role: "owner" }) },
      "@/lib/supabaseAdmin": { supabaseAdmin: { from: () => makeQuery(), storage: { from: () => ({ async download(pathname) { downloads++; assert.equal(pathname, `uploaded-artwork/building-your-therapy-practice/${filename}`); return { data: new Blob([image]), error: null }; } }) } } },
    });
    const request = new Request(`http://localhost/api/resources/${ids.request}/export?format=pptx`);
    request.nextUrl = new URL(request.url);
    const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = base;
    try { return { response: await route.GET(request), downloads }; }
    finally { if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl; }
  }

  const allowed = await invoke();
  assert.equal(allowed.response.status, 200);
  assert.equal(allowed.downloads, 1);
  assert.ok(zipNames(Buffer.from(await allowed.response.arrayBuffer())).some((name) => /^ppt\/media\/image.*\.png$/.test(name)));
  const shared = await invoke(true);
  assert.equal(shared.response.status, 400);
  assert.equal(shared.downloads, 0);
});

test("unauthenticated export is rejected by the tenant route before resource or storage access", async () => {
  let databaseTouched = false;
  const route = loadNative("app/api/resources/[id]/export/route.ts", new Map(), {
    "next/server": { NextRequest: Request, NextResponse: class extends Response { static json(body, init) { return Response.json(body, init); } } },
    "@/lib/tenantRoute.server": { withTenantRoute: () => async () => Response.json({ error: "Not signed in" }, { status: 401 }) },
    "@/lib/supabaseAdmin": { supabaseAdmin: { from() { databaseTouched = true; throw new Error("database must not be queried"); }, storage: { from() { databaseTouched = true; throw new Error("storage must not be queried"); } } } },
  });
  const req = new Request(`http://localhost/api/resources/${ids.request}/export?format=pptx`);
  req.nextUrl = new URL(req.url);
  const response = await route.GET(req);
  assert.equal(response.status, 401);
  assert.equal(databaseTouched, false);
});
