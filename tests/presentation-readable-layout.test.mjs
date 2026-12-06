import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
function loadTs(file, mocks = {}) {
  const source = fs.readFileSync(path.resolve(file), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", output)(name => mocks[name] ?? require(name), loaded, loaded.exports);
  return loaded.exports;
}

const geometry = loadTs("lib/presentationCanonical/layouts.ts");

test("all six compositions keep editable text and the audience prompt outside the artwork bounds", () => {
  const g = geometry.PRESENTATION_GEOMETRY;
  assert.ok(g.textColumn.right < g.artworkPanel.x, "text column must not touch the artwork panel");
  assert.ok(g.audiencePrompt.x + g.audiencePrompt.width < g.artworkPanel.x, "audience prompt must remain in the text-safe column");
  assert.ok(g.audiencePrompt.y > g.artworkPanel.y + g.artworkPanel.height, "prompt must sit below, not over, the 3:2 panel artwork");
  assert.ok(g.audiencePrompt.y + g.audiencePrompt.height < g.footer.y, "prompt must not collide with the slide footer");
  for (const layout of Object.keys(geometry.PRESENTATION_LAYOUTS)) {
    assert.ok(geometry.PRESENTATION_LAYOUTS[layout], `layout ${layout} has shared geometry`);
    assert.ok(g.artworkPanel.x + g.artworkPanel.width < g.page.width - g.margin.right, `${layout} leaves a right gutter`);
  }
});

test("Root body and large-text token pairs meet WCAG contrast baselines", () => {
  const c = geometry.PRESENTATION_TOKENS.colours;
  for (const [foreground, background] of [
    [c.ink, c.paper], [c.muted, c.paper], [c.teal, c.white], [c.white, c.ink],
    [c.ink, "E8F0EF"], [c.ink, "F0F5E9"],
  ]) {
    assert.ok(geometry.contrastRatio(foreground, background) >= 4.5, `${foreground} on ${background} must meet 4.5:1`);
  }
});

test("browser renderer uses readable text-safe artwork treatments and preserves full illustrations", () => {
  const css = fs.readFileSync("app/dashboard/resources/canonical/[id]/canonical-player.css", "utf8");
  assert.match(css, /rp-art-side\{[^}]*aspect-ratio:3\/2/);
  assert.match(css, /rp-art-side \.rp-art-image,\.rp-art-panel \.rp-art-image\{object-fit:contain\}/);
  assert.match(css, /rp-artwork-panel \.rp-audience-prompt\{right:37%/);
  assert.match(css, /rp-background-scrim/);
  assert.match(css, /\.rp-layout-exercise \.rp-background-scrim/);
});

test("canonical presenter, export and audience launch retain the selected organisation scope", () => {
  const player = fs.readFileSync("app/dashboard/resources/canonical/[id]/CanonicalPlayer.tsx", "utf8");
  const library = fs.readFileSync("app/dashboard/resources/page.tsx", "utf8");
  assert.match(player, /searchParams\.get\("organisationId"\)/);
  assert.match(player, /query\.set\("organisationId", organisationId\)/);
  assert.match(player, /view: "audience"/);
  assert.match(library, /view=presenter&organisationId=\$\{encodeURIComponent\(organisationId \|\| ""\)\}/);
  assert.match(player, /tenantFetch\(`\/api\/resources\/\$\{encodeURIComponent\(resourceId\)\}\?\$\{query\.toString\(\)\}`/);
});

test("slide artwork prompt receives only bounded commissioning context and requests a legible composition", async () => {
  const captured = { prompt: "" };
  class MockOpenAI {
    constructor() { this.images = { generate: async request => { captured.prompt = request.prompt; return { data: [{ b64_json: Buffer.from("synthetic").toString("base64") }] }; } }; }
  }
  const mocks = {
    "@/lib/tenantRoute.server": { withTenantRoute: (handler, options = {}) => async req => handler(req, { organisationId: "synthetic-org", messages: [], ...(options.includeRequestBody ? { requestBody: await req.clone().json().catch(() => ({})) } : {}) }) },
    "next/server": { NextResponse: { json: (body, init = {}) => Response.json(body, { status: init.status || 200 }) } },
    openai: { __esModule: true, default: MockOpenAI },
    "@/lib/supabaseAdmin": { supabaseAdmin: { storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "https://synthetic.invalid/art.png" } }) }) } } },
    "@/lib/presentationCanonical/providerUsage": { CANONICAL_IMAGE_MODEL: "gpt-image-2", imageProviderUsage: () => ({ model: "gpt-image-2", inputTokens: 0, outputTokens: 0, totalTokens: 0 }) },
  };
  process.env.OPENAI_API_KEY = "synthetic-test-only";
  const route = loadTs("app/api/ai/slide-image/route.ts", mocks);
  const response = await route.POST(new Request("http://local.test/api/ai/slide-image", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    slideTitle: "Safe handover after a difficult guest interaction", slideGoal: "Practise sharing a useful next step at shift change", bullets: ["Agree what needs follow-up"],
    visualDirection: "A hotel duty supervisor and guest-services colleague reviewing a handover board beside the staff entrance",
    artworkPlacement: "panel", slideLayout: "exercise", canonicalPresentationVersion: "root-presentation/2", commissioningContext: { topic: "Stress and recovery", audience: "hotel supervisors and guest-facing staff", audienceKnowledgeLevel: "beginner", deliveryContext: "hotel lobby and staff handover", requirements: "Shift fatigue, unpredictable guest demands, interrupted breaks", intendedOutcomes: "Practise a clear handover", sourceReference: "must-not-be-sent" },
  }) }));
  assert.equal(response.status, 200);
  assert.match(captured.prompt, /hotel supervisors and guest-facing staff/);
  assert.match(captured.prompt, /Shift fatigue, unpredictable guest demands/);
  assert.match(captured.prompt, /distinct, concrete scene/);
  assert.match(captured.prompt, /complete, visually legible 3:2 editorial scene/);
  assert.match(captured.prompt, /MEDIUM FIRST: create a hand-painted 2D editorial illustration/);
  assert.match(captured.prompt, /layered gouache and watercolour shapes/);
  assert.match(captured.prompt, /avoid cinematic or photographic lighting effects/);
  assert.doesNotMatch(captured.prompt, /must-not-be-sent/);
  assert.match(captured.prompt, /all slide text is separate and editable/);
});

test("legacy snake-case slide goals still reach the canonical illustrated image path", async () => {
  const captured = { prompt: "" };
  class MockOpenAI {
    constructor() { this.images = { generate: async request => { captured.prompt = request.prompt; return { data: [{ b64_json: Buffer.from("synthetic").toString("base64") }] }; } }; }
  }
  const mocks = {
    "@/lib/tenantRoute.server": { withTenantRoute: (handler, options = {}) => async req => handler(req, { organisationId: "synthetic-org", messages: [], ...(options.includeRequestBody ? { requestBody: await req.clone().json().catch(() => ({})) } : {}) }) },
    "next/server": { NextResponse: { json: (body, init = {}) => Response.json(body, { status: init.status || 200 }) } },
    openai: { __esModule: true, default: MockOpenAI },
    "@/lib/supabaseAdmin": { supabaseAdmin: { storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: "https://synthetic.invalid/art.png" } }) }) } } },
    "@/lib/presentationCanonical/providerUsage": { CANONICAL_IMAGE_MODEL: "canonical-image-model", imageProviderUsage: () => ({ model: "canonical-image-model", inputTokens: 0, outputTokens: 0, totalTokens: 0 }) },
  };
  const route = loadTs("app/api/ai/slide-image/route.ts", mocks);
  const response = await route.POST(new Request("http://local.test/api/ai/slide-image", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    slide_goal: "Show the room-ready handover at a hotel front desk", artworkDirection: "Editorial hotel scene with a handover board", textSafeArea: "Clear left panel", contrastTreatment: "Opaque pale content panel", speakerNotes: `PRIVATE ${"facilitator-only content ".repeat(3000)}`,
  }) }));
  assert.equal(response.status, 200);
  assert.ok(captured.prompt.length < 32000);
  assert.doesNotMatch(captured.prompt, /PRIVATE|facilitator-only content/);
  assert.match(captured.prompt, /Slide title: Show the room-ready handover/);
  assert.match(captured.prompt, /MEDIUM FIRST: create a hand-painted 2D editorial illustration/);
});
