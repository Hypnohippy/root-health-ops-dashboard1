import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { PDFDocument, PDFDict, PDFName } = require("pdf-lib");
function loadTs(file, cache = new Map(), mocks = {}) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const loadedModule = { exports: {} }; cache.set(absolute, loadedModule);
  const source = fs.readFileSync(absolute, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, resolveJsonModule: true } }).outputText;
  const localRequire = name => name in mocks ? mocks[name] : name.startsWith(".") && name.endsWith(".json") ? require(path.resolve(path.dirname(absolute), name)) : name.startsWith(".") ? loadTs(path.resolve(path.dirname(absolute), `${name}.ts`), cache, mocks) : require(name);
  new Function("require", "module", "exports", output)(localRequire, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

const demo = loadTs("lib/presentationCanonical/harbourlightDemo.ts", new Map(), { "server-only": {} });
const revision = loadTs("lib/presentationCanonical/harbourlightAcceptanceRevision.ts", new Map(), { "server-only": {} });
const guidance = loadTs("lib/presentationCanonical/teachingGuidance.ts");
const calm = loadTs("lib/presentationCanonical/rootCalmAdapter.ts", new Map(), { "@/lib/creativeDirection": { ROOT_PRESET: {}, rootCreative: () => ({}), creativeDirection: () => null } });
const harbourlightPdf = loadTs("lib/presentationCanonical/harbourlightAudiencePdf.server.ts", new Map(), { "server-only": {} });

test("fictional Harbourlight uses the existing eight saved slides and local copies of their approved artwork", () => {
  const model = demo.harbourlightDemoModel("presenter");
  assert.equal(model.source.resourceId, "fictional-harbourlight-demo");
  assert.match(model.title, /Steadier Shift/);
  assert.equal(model.slides.length, 8);
  assert.equal(model.slides[0].audience.statements.length, 2, "the one-slide display sample demonstrates concise audience copy");
  assert.match(model.slides[0].audience.prompt, /fictional late-shift scenario/);
  const saved = JSON.parse(fs.readFileSync("lib/presentationCanonical/harbourlight-preview-resource.json", "utf8"));
  const sourceModel = loadTs("lib/presentationCanonical/model.ts").adaptOpsResource(saved);
  assert.equal(saved.content.slides[0].bullets.length, 3, "the accepted source snapshot remains unchanged");
  assert.equal(model.slides[0].presenter.notes, sourceModel.slides[0].presenter.notes, "the full private guidance remains intact");
  assert.equal(model.source.brief.status, "recorded");
  assert.match(model.source.brief.requirements, /fictional/i);
  assert.equal("organisation_id" in model.source, false);
  for (const [index, slide] of model.slides.entries()) {
    assert.equal(slide.artwork.url, `/demo/harbourlight/slide-${index + 1}.png`);
    assert.equal(slide.artwork.source, "generated");
    assert.ok(fs.statSync(`public${slide.artwork.url}`).size > 100_000);
    assert.equal(guidance.parsePresenterGuidance(slide.presenter.notes).length, 8);
    assert.ok(slide.presenter.notes.split(/\s+/).length > 350, `slide ${index + 1} retains substantive teaching guidance`);
    assert.ok(calm.professionalGuidanceSections(slide)?.length >= 7, `slide ${index + 1} has private Professional guidance`);
  }
  const totals = model.slides.map(slide => slide.presenter.teachingDesign.privateGuidance.timing.total);
  assert.ok(totals.every(Number.isFinite));
  assert.equal(totals.reduce((sum, value) => sum + value, 0), 60);
});

test("audience fixture is server-projected and contains no brief or presenter guidance", () => {
  const audience = demo.harbourlightDemoModel("audience");
  const serialized = JSON.stringify(audience);
  assert.equal(audience.slides.length, 8);
  assert.equal("source" in audience, false);
  assert.equal("audienceTakeaway" in audience, false);
  assert.ok(audience.slides.every(slide => slide.audience.purpose === ""));
  assert.doesNotMatch(serialized, /speaker_notes|Teaching script|Background knowledge|Presenter safeguards|FICTIONAL commissioning brief/i);
  assert.ok(audience.slides.every(slide => slide.artwork.url.startsWith("/demo/harbourlight/")));
});

test("visual acceptance revision improves every slide without overwriting the historical deck or private teaching plan", () => {
  const model = revision.harbourlightAcceptanceRevisionModel("presenter");
  const historical = demo.harbourlightDemoModel("presenter");
  const saved = JSON.parse(fs.readFileSync("lib/presentationCanonical/harbourlight-preview-resource.json", "utf8"));
  assert.equal(model.source.resourceId, "fictional-harbourlight-acceptance-revision-2");
  assert.equal(model.slides.length, 8);
  assert.equal(model.delivery.duration, historical.delivery.duration);
  assert.equal(model.title, historical.title);
  assert.equal(saved.content.slides[0].generated_image_url, "/demo/harbourlight/slide-1.png", "the original saved-deck artwork path remains intact");
  assert.equal(saved.content.slides[0].bullets.length, 3, "the historical source content remains intact");
  assert.deepEqual(model.slides.map(slide => slide.layout), ["hero", "evidence", "evidence", "exercise", "summary", "framework", "framework", "summary"]);
  assert.ok(new Set(model.slides.map(slide => slide.layout)).size >= 5, "varied Root Calm compositions are used");
  const artworkHashes = new Set();
  for (const [index, slide] of model.slides.entries()) {
    const asset = `public${slide.artwork.url}`;
    assert.equal(slide.artwork.url, `/demo/harbourlight-revision-2/slide-${index + 1}.webp`);
    assert.equal(slide.artwork.placement, "panel");
    assert.equal(slide.artwork.source, "generated");
    assert.equal(slide.artwork.contrast, "dark");
    assert.match(slide.artwork.direction, /hotel/i);
    assert.ok(fs.statSync(asset).size > 100_000);
    artworkHashes.add(require("node:crypto").createHash("sha256").update(fs.readFileSync(asset)).digest("hex"));
    assert.equal(slide.presenter.notes, historical.slides[index].presenter.notes, `slide ${index + 1} private guidance is preserved`);
    assert.deepEqual(slide.presenter.teachingDesign, historical.slides[index].presenter.teachingDesign, `slide ${index + 1} teaching plan is preserved`);
    assert.ok(slide.audience.statements.length <= 3, `slide ${index + 1} audience copy stays concise`);
    assert.ok(slide.audience.statements.every(statement => statement.split(/\s+/).length <= 13), `slide ${index + 1} statements are presentation-sized`);
  }
  assert.equal(artworkHashes.size, 8, "each slide has distinct, purpose-specific artwork");
  assert.deepEqual(model.slides.map(slide => slide.presenter.teachingDesign.privateGuidance.timing.total).reduce((a, b) => a + b, 0), 60);
  assert.deepEqual(model.slides[1].audience.columnHeadings, ["On shift", "Between shifts"]);
  assert.deepEqual(model.slides[2].audience.columnHeadings, ["Possible work cues", "What we cannot infer"]);
});

test("revision audience route remains an audience-safe allowlist with no notes or commissioning brief", () => {
  const audience = revision.harbourlightAcceptanceRevisionModel("audience");
  const serialized = JSON.stringify(audience);
  assert.equal(audience.slides.length, 8);
  assert.equal("source" in audience, false);
  assert.doesNotMatch(serialized, /speaker_notes|Teaching script|Background knowledge|Presenter safeguards|fictional commissioning brief/i);
  assert.ok(audience.slides.every(slide => slide.artwork.url.startsWith("/demo/harbourlight-revision-2/")));
  const route = fs.readFileSync("app/demo/harbourlight/page.tsx", "utf8");
  assert.match(route, /query\.revision === "2"/);
  assert.match(route, /harbourlightAcceptanceRevisionModel\(view\)/);
  assert.match(route, /revision=2&view=audience/);
});

test("fictional route is read-only, bypasses tenant fetches, and hides consultant invite/export mutations", () => {
  const player = fs.readFileSync("app/dashboard/resources/canonical/[id]/CanonicalPlayer.tsx", "utf8");
  const route = fs.readFileSync("app/dashboard/resources/canonical/[id]/page.tsx", "utf8");
  const previewRoute = fs.readFileSync("app/demo/harbourlight/page.tsx", "utf8");
  const proxy = fs.readFileSync("proxy.ts", "utf8");
  assert.match(route, /route\.id === HARBOURLIGHT_DEMO_RESOURCE_ID/);
  assert.match(previewRoute, /harbourlightDemoModel\(view\)/);
  assert.match(previewRoute, /resourceIdOverride=\{revision \? HARBOURLIGHT_REVISION_2_ID : HARBOURLIGHT_DEMO_RESOURCE_ID\}/);
  assert.match(previewRoute, /revision \? "\/demo\/harbourlight\?revision=2&view=audience" : "\/demo\/harbourlight\?view=audience"/);
  assert.match(proxy, /demo\/harbourlight/);
  assert.match(player, /resourceIdOverride/);
  assert.match(player, /audienceHref \|\| `\/dashboard\/resources\/canonical/);
  assert.match(player, /if \(fictionalDemo\)/);
  assert.match(player, /if \(!model \|\| fictionalDemo \|\| !isCanonicalModel\(model\)\) return/);
  assert.match(player, /!fictionalDemo && <div className="mx-auto[^\n]+ExternalDeliveryAction/);
  assert.match(player, /!fictionalDemo && <a href=\{`\/dashboard\/resources/);
  assert.match(player, /BroadcastChannel\(channelName\(resourceId\)\)/);
  assert.match(player, /localStorage\.setItem\(syncKey\(resourceId\)/);
});

test("Root Calm default uses prominent artwork, dark-green presentation canvases and high-contrast footers", () => {
  const css = fs.readFileSync("app/dashboard/resources/solution-slides.css", "utf8");
  const direction = fs.readFileSync("lib/presentationCanonical/rootCalmAdapter.ts", "utf8");
  assert.match(css, /\.root-canvas\{aspect-ratio:16\/9;\s*background:var\(--root-ink\)/);
  assert.match(css, /\.root-art-panel \.root-art\{left:auto;\s*width:46%\}/);
  assert.match(css, /font-size:1cqw;\s*font-weight:600;\s*letter-spacing:\.16em;\s*color:#e0eadc/);
  assert.match(css, /\.root-framework \.root-next/);
  assert.match(direction, /const contrast = slide\.artwork\.contrast/);
  assert.match(css, /\.root-contrast-dark\.root-evidence \.root-canvas\{background:var\(--root-ink\)/);
  assert.match(css, /\.root-contrast-dark\.root-divider \.root-canvas\{background:var\(--root-ink\)/);
  assert.match(css, /\.root-contrast-dark \.root-evidence-columns h3[\s\S]*?color:var\(--root-accent\)/);
});

test("Harbourlight audience PDF contains eight 16:9 pages with embedded slide artwork and no private projection", async () => {
  const bytes = await harbourlightPdf.buildHarbourlightRevision2AudiencePdf();
  assert.ok(bytes.byteLength < 10_000_000, "the eight-slide PDF stays within its 10 MB download-size regression budget");
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 8);
  for (const [index, page] of pdf.getPages().entries()) {
    const { width, height } = page.getSize();
    assert.equal(width, 960, `page ${index + 1} width`);
    assert.equal(height, 540, `page ${index + 1} height`);
    const resources = page.node.Resources();
    const images = resources?.lookup(PDFName.of("XObject"), PDFDict);
    assert.ok(images && images.keys().length > 0, `page ${index + 1} embeds its artwork`);
  }
  const audience = revision.harbourlightAcceptanceRevisionModel("audience");
  assert.doesNotMatch(JSON.stringify(audience), /speaker_notes|Teaching script|Background knowledge|Presenter safeguards|consultant briefing/i);
  const exporter = fs.readFileSync("lib/presentationCanonical/exporters.server.ts", "utf8");
  assert.match(exporter, /const dark = \["hero", "framework", "exercise", "summary"\]\.includes\(item\.layout\) \|\| item\.artwork\.contrast === "dark"/, "PDF follows each slide's approved Root Calm contrast mode");
  assert.match(exporter, /const headings = item\.audience\.columnHeadings \?\?/, "PDF preserves authored evidence headings");
});

test("audience view offers full-screen and safe PDF actions and no longer exposes unreliable browser printing", () => {
  const player = fs.readFileSync("app/dashboard/resources/canonical/[id]/CanonicalPlayer.tsx", "utf8");
  const styles = fs.readFileSync("app/dashboard/resources/canonical/[id]/canonical-player.css", "utf8");
  const page = fs.readFileSync("app/demo/harbourlight/page.tsx", "utf8");
  const route = fs.readFileSync("app/api/demo/harbourlight/pdf/route.ts", "utf8");
  assert.match(player, /Present full screen/);
  assert.match(player, /requestFullscreen\(\)/);
  assert.match(player, /Download audience PDF/);
  assert.match(player, /share only this Audience window/);
  assert.doesNotMatch(player, /Print all slides|window\.print\(\)|setPrintAll/);
  assert.match(styles, /\.rp-view-audience:fullscreen \.rp-controls[\s\S]*?display:none/);
  assert.match(styles, /\.rp-view-audience:fullscreen \.rp-stage \.root-slide-shell\{width:min\(100vw,177\.7778vh\)/);
  assert.match(styles, /minmax\(400px,1fr\)/, "presenter guidance gets a readable desktop column");
  assert.match(page, /audiencePdfHref=\{revision \? "\/api\/demo\/harbourlight\/pdf\?revision=2" : undefined\}/);
  assert.match(route, /audiencePresentation|buildHarbourlightRevision2AudiencePdf/);
  assert.match(route, /application\/pdf/);
  assert.match(route, /revision.*2/);
});
