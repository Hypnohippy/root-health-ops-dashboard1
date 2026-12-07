import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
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
const guidance = loadTs("lib/presentationCanonical/teachingGuidance.ts");
const calm = loadTs("lib/presentationCanonical/rootCalmAdapter.ts", new Map(), { "@/lib/creativeDirection": { ROOT_PRESET: {}, rootCreative: () => ({}), creativeDirection: () => null } });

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

test("fictional route is read-only, bypasses tenant fetches, and hides consultant invite/export mutations", () => {
  const player = fs.readFileSync("app/dashboard/resources/canonical/[id]/CanonicalPlayer.tsx", "utf8");
  const route = fs.readFileSync("app/dashboard/resources/canonical/[id]/page.tsx", "utf8");
  const previewRoute = fs.readFileSync("app/demo/harbourlight/page.tsx", "utf8");
  const proxy = fs.readFileSync("proxy.ts", "utf8");
  assert.match(route, /route\.id === HARBOURLIGHT_DEMO_RESOURCE_ID/);
  assert.match(previewRoute, /harbourlightDemoModel\(view\)/);
  assert.match(previewRoute, /resourceIdOverride=\{HARBOURLIGHT_DEMO_RESOURCE_ID\}/);
  assert.match(previewRoute, /audienceHref="\/demo\/harbourlight\?view=audience"/);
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
  assert.match(direction, /contrast: lightCanvas \? "light" : "dark"/);
});
