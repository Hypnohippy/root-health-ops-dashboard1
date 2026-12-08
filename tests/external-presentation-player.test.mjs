import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

function load(file, mocks = {}) {
  const testModule = { exports: {} };
  const source = fs.readFileSync(file, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  vm.runInNewContext(compiled, { module: testModule, exports: testModule.exports, require: name => name in mocks ? mocks[name] : name.startsWith("@/") ? load(path.join(process.cwd(), name.slice(2) + (name.endsWith(".server") ? ".ts" : ".ts")), mocks) : require(name), process: { env: { NODE_ENV: "test" } }, Buffer, URL, Date, console, crypto: require("node:crypto") });
  return testModule.exports;
}

const org = "78fa2ac8-e7b6-4b9b-9604-035723ece6b1";
const resourceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const deliveryId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const supabaseUrl = "https://isolated-project.supabase.co";
const imageUrl = `${supabaseUrl}/storage/v1/object/public/resource-library-images/${org}/presentations/therapy/slide.png`;
const rawSlide = { slide_title: "Practice a pause", bullets: ["Notice", "Choose"], audience_prompt: "Which step feels useful?", slide_goal: "Teach a pause", speaker_notes: "Private: allow reflection", generated_image_url: imageUrl, uploaded_image_url: "", active_image_source: "generated", creative_direction: { preset: "root-calm-premium", version: 1, layout: "exercise", artwork: "background", contrast: "dark" } };
const rawResource = { id: resourceId, organisation_id: org, title: "Synthetic presentation", resource_type: "presentation", created_at: "2026-12-02T00:00:00.000Z", content: { presentationObjective: "Practice a pause", slides: [rawSlide] } };
const helpers = load("lib/externalPresentation.ts");
const externalPlayer = load("app/external-presentations/ExternalPlayer.tsx", {
  "./external-player.module.css": {},
  "@/app/dashboard/resources/SolutionSlide": { default: () => null },
  "@/app/dashboard/resources/PresenterGuidance": { default: () => null },
});

test("snapshot freezes original creative slide content while audience projection omits private guidance", () => {
  const snapshot = helpers.buildExternalSnapshot({ resource: rawResource, organisationId: org, supabaseUrl, deliveryId, artworkPaths: { "0": `${deliveryId}/0.png` } });
  const audienceSlide = snapshot.audience.content.slides[0];
  assert.equal(audienceSlide.slide_title, "Practice a pause");
  assert.deepEqual(Array.from(audienceSlide.bullets), ["Notice", "Choose"]);
  assert.equal(audienceSlide.generated_image_url, `/api/external-presentations/${deliveryId}/artwork/0`);
  assert.equal(audienceSlide.speaker_notes, undefined);
  assert.equal(audienceSlide.slide_goal, undefined);
  assert.equal(snapshot.presenterSlides[0].goal, "Teach a pause");
  assert.equal(snapshot.presenterSlides[0].notes, "Private: allow reflection");
});

test("canonical snapshot keeps audience content allowlisted and sends de-identified commissioning brief plus Professional cues only to presenter", () => {
  const canonicalResource = structuredClone(rawResource);
  canonicalResource.content = {
    ...canonicalResource.content,
    objective: "Practise safe conversations at work",
    learning_objectives: ["Distinguish observations from assumptions"],
    canonical_source_brief: { version: 1, values: {
      topic: "Shift recovery", objective: "Practise safe conversations at work", audience: "Fictional hotel supervisors", audienceKnowledgeLevel: "beginner", duration: "60 minutes", deliveryContext: "In-person workshop",
      requirements: "Fictional commissioning brief; aggregated scenario context only. No individual employee information.", evidenceContext: "Fictional scenario only.", intendedOutcomes: "Participants practise a next step.", rationale: "Commissioned to practise safe responses to disrupted breaks.", sourceReference: "",
    } },
    canonical_educational_plan: { version: "root-educational-plan/2", plan: { brief_interpretation: "Fictional hotel shift context", learning_objectives: ["Distinguish observations from assumptions"], evidence_boundaries: "No individual findings." } },
    slides: [{ ...rawSlide, educational_design: {
      learning_objective: "Distinguish observation from inference", teaching_approach: "Explain and discuss", workplace_examples: ["Fictional handover example"], activity: { instructions: "Invite an optional response", debrief: "Summarise the distinction" },
      private_guidance: { teaching_script: "An aggregate pattern is not an individual diagnosis. It does not prove what caused the pattern.", background_knowledge: "An aggregate combines responses. It cannot identify one person's situation.", facilitation: "Invite a response and close with a summary.", discussion: { question: "What else could explain this?", likely_response: "Shift timing", follow_up: "What would we need to know?" }, timing: { total: 8, teaching: 3, participation: 3, discussion: 2 }, transition: "Next, practise a response.", safeguards: "Do not infer individual health." },
    } }],
  };
  const snapshot = helpers.buildExternalSnapshot({ resource: canonicalResource, organisationId: org, supabaseUrl, deliveryId, artworkPaths: { "0": `${deliveryId}/0.png` } });
  assert.equal(snapshot.objective, "Practise safe conversations at work");
  assert.equal(snapshot.audience.content.slides[0].purpose, undefined);
  assert.equal(snapshot.audience.content.slides[0].canonical_source_brief, undefined);
  assert.match(snapshot.consultantBrief.employerContext, /Fictional commissioning brief/);
  assert.match(snapshot.consultantBrief.selectionRationale, /disrupted breaks/);
  assert.match(snapshot.consultantBrief.preparation.join(" "), /Confirm venue/);
  assert.match(snapshot.consultantBrief.sessionRunSheet[0].timing, /8 min total/);
  assert.match(snapshot.consultantBrief.sessionRunSheet[0].activity, /optional response/);
  assert.match(snapshot.consultantBrief.sessionRunSheet[0].discussion, /What else could explain this/);
  assert.doesNotMatch(JSON.stringify(snapshot.audience), /Fictional commissioning brief|disrupted breaks|No individual employee information/);
  assert.equal(snapshot.presenterSlides[0].notes, "Private: allow reflection");
  assert.ok(snapshot.presenterSlides[0].professionalGuidance.some(section => section.title === "Subject essentials" && /aggregate combines responses/.test(section.content)));
  assert.ok(snapshot.presenterSlides[0].professionalGuidance.some(section => section.title === "Timing" && /Total 8 min/.test(section.content)));
});

test("canonical external preparation rejects directly identifying employee information", () => {
  const canonicalResource = structuredClone(rawResource);
  canonicalResource.content.canonical_source_brief = { version: 1, values: { topic: "Workshop", requirements: "Employee named Jamie Smith at jamie@example.test needs support." } };
  assert.throws(() => helpers.buildExternalSnapshot({ resource: canonicalResource, organisationId: org, supabaseUrl, deliveryId, artworkPaths: { "0": `${deliveryId}/0.png` } }), /identifiable employee details/);
});

test("artwork freezing accepts only same-project, same-organisation source object paths", () => {
  assert.match(helpers.ownedArtworkPath(imageUrl, supabaseUrl, org, resourceId), /^78fa2ac8-e7b6-4b9b-9604-035723ece6b1\/presentations\//);
  assert.equal(helpers.ownedArtworkPath(imageUrl.replace(org, "other-org"), supabaseUrl, org, resourceId), null);
  assert.equal(helpers.ownedArtworkPath("https://images.example.test/a.png", supabaseUrl, org, resourceId), null);
  assert.equal(helpers.ownedArtworkPath(imageUrl + "?token=private", supabaseUrl, org, resourceId), null);
  assert.equal(helpers.ownedArtworkPath(`${supabaseUrl}/storage/v1/object/public/other-bucket/${org}/a.png`, supabaseUrl, org, resourceId), null);
  assert.equal(helpers.ownedArtworkPath(`${supabaseUrl}/storage/v1/object/public/resource-library-images/${org}/${resourceId}/../other.png`, supabaseUrl, org, resourceId), null);
});

test("canonical external snapshot preserves the selected uploaded artwork when both uploaded and generated assets exist", () => {
  const uploadUrl = `${supabaseUrl}/storage/v1/object/public/resource-library-images/${org}/${resourceId}/approved.png`;
  const canonicalResource = { ...rawResource, content: { ...rawResource.content, canonical_source_brief: { version: 1, values: { topic: "Synthetic", requirements: "Fictional test." } }, slides: [{ ...rawSlide, active_image_source: "uploaded", uploaded_image_url: uploadUrl }] } };
  const snapshot = helpers.buildExternalSnapshot({ resource: canonicalResource, organisationId: org, supabaseUrl, deliveryId, artworkPaths: { "0": `${deliveryId}/0.png` } });
  const slide = snapshot.audience.content.slides[0];
  assert.equal(slide.active_image_source, "upload");
  assert.equal(slide.uploaded_image_url, `/api/external-presentations/${deliveryId}/artwork/0`);
  assert.equal(slide.generated_image_url, "");
});

test("capabilities are random-format checked and persisted only as one-way hashes", () => {
  const token = helpers.createCapabilityToken();
  assert.equal(helpers.validCapabilityToken(token), true);
  assert.equal(helpers.validCapabilityToken(token + "x"), false);
  assert.equal(helpers.hashCapabilityToken(token).length, 64);
  assert.notEqual(helpers.hashCapabilityToken(token), token);
});

test("redemption sends only a token hash to Supabase and sets an HttpOnly scoped session cookie", async () => {
  const token = helpers.createCapabilityToken();
  let rpcArgs;
  let cookie;
  const route = load("app/api/external-presentations/redeem/route.ts", {
    "@/lib/supabaseAdmin": { supabaseAdmin: { rpc: async (name, args) => { assert.equal(name, "redeem_external_presentation_capability"); rpcArgs = args; return { data: [{ delivery_id: deliveryId, access_role: "presenter", expires_at: new Date(Date.now() + 86400000).toISOString() }], error: null }; } } },
    "@/lib/externalPresentation.server": { PRESENTER_COOKIE: "root_external_presenter", AUDIENCE_COOKIE: "root_external_audience", secureToken: () => "Q".repeat(43) },
    "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200, cookies: { set: (name, value, options) => { cookie = { name, value, options }; } } }) } },
  });
  const response = await route.POST({ headers: new Headers({ origin: "https://ops.test", "content-type": "application/json" }), nextUrl: new URL("https://ops.test/api/external-presentations/redeem"), text: async () => JSON.stringify({ token, kind: "presenter" }) });
  assert.equal(response.status, 200);
  assert.equal(rpcArgs.p_capability_hash, helpers.hashCapabilityToken(token));
  assert.notEqual(rpcArgs.p_capability_hash, token);
  assert.equal(JSON.stringify(response.body).includes(token), false);
  assert.equal(cookie.name, "root_external_presenter");
  assert.equal(cookie.value, "Q".repeat(43));
  assert.equal(cookie.options.httpOnly, true);
  assert.equal(cookie.options.path, "/api/external-presentations");
  assert.equal(cookie.options.sameSite, "strict");
});

test("cross-origin redemption is rejected before database access", async () => {
  const token = helpers.createCapabilityToken(); let calls = 0;
  const route = load("app/api/external-presentations/redeem/route.ts", {
    "@/lib/supabaseAdmin": { supabaseAdmin: { rpc: async () => { calls++; return {}; } } },
    "@/lib/externalPresentation.server": { PRESENTER_COOKIE: "p", AUDIENCE_COOKIE: "a", secureToken: () => "Q".repeat(43) },
    "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200 }) } },
  });
  const response = await route.POST({ headers: new Headers({ origin: "https://attacker.test" }), nextUrl: new URL("https://ops.test/api/external-presentations/redeem"), text: async () => JSON.stringify({ token, kind: "presenter" }) });
  assert.equal(response.status, 403);
  assert.equal(calls, 0);
});

test("external preparation requires explicit approval and owner/admin role", async () => {
  let role = "manager", preparations = 0;
  const route = load("app/api/external-presentations/prepare/route.ts", {
    "@/lib/tenantAuth": { requireOrganisation: async () => ({ organisationId: org, userId: "operator", role }) },
    "@/lib/externalPresentation.server": { prepareExternalDelivery: async input => { preparations++; assert.equal(input.organisationId, org); return { deliveryId, emailDelivery: "not_configured" }; } },
    "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200 }) } },
  });
  const request = approved => ({ headers: new Headers({ origin: "https://ops.test", "content-type": "application/json" }), nextUrl: new URL("https://ops.test/api/external-presentations/prepare"), url: "https://ops.test/api/external-presentations/prepare", text: async () => JSON.stringify({ organisationId: org, resourceId, presenterEmail: "synthetic@example.test", approvedForExternalDelivery: approved }) });
  assert.equal((await route.POST(request(true))).status, 403);
  role = "admin";
  assert.equal((await route.POST(request(false))).status, 400);
  assert.equal(preparations, 0);
  const success = await route.POST(request(true));
  assert.equal(success.status, 200);
  assert.equal(preparations, 1);
  const action = fs.readFileSync("app/dashboard/resources/ExternalDeliveryAction.tsx", "utf8");
  assert.match(action, /confirmed no identifiable employee information or individual health details are included/);
});

test("delivery expiry and revocation fail closed", () => {
  assert.equal(helpers.isDeliveryActive({ expires_at: new Date(Date.now() + 60_000).toISOString(), revoked_at: null }), true);
  assert.equal(helpers.isDeliveryActive({ expires_at: new Date(Date.now() - 60_000).toISOString(), revoked_at: null }), false);
  assert.equal(helpers.isDeliveryActive({ expires_at: new Date(Date.now() + 60_000).toISOString(), revoked_at: new Date().toISOString() }), false);
});

test("request session is pinned to one delivery and the correct presenter cookie role", async () => {
  const token = helpers.createCapabilityToken();
  const filters = [];
  const service = load("lib/externalPresentation.server.ts", {
    "server-only": {},
    "@/lib/supabaseAdmin": { supabaseAdmin: { from(table) {
      const where = {};
      const query = {
        select() { return query; },
        eq(key, value) { where[key] = value; filters.push([table, key, value]); return query; },
        is(key, value) { where[key] = value; return query; },
        gt(key, value) { where[key] = value; return query; },
        maybeSingle: async () => {
          if (table === "external_presentation_sessions") return where.delivery_id === deliveryId && where.token_hash === helpers.hashCapabilityToken(token)
            ? { data: { id: "session", delivery_id: deliveryId, access_role: "presenter", expires_at: new Date(Date.now() + 60000).toISOString() } } : { data: null };
          return where.id === deliveryId && where.active === true && where.revoked_at === null
            ? { data: { id: deliveryId, expires_at: new Date(Date.now() + 60000).toISOString(), revoked_at: null, snapshot: {} } } : { data: null };
        },
      };
      return query;
    } } },
  });
  const req = { headers: new Headers({ cookie: `root_external_presenter=${token}` }) };
  assert.ok(await service.liveAccess(req, deliveryId, "presenter"));
  assert.equal(await service.liveAccess(req, "cccccccc-cccc-4ccc-8ccc-cccccccccccc", "presenter"), null);
  assert.equal(await service.liveAccess(req, deliveryId, "audience"), null);
  assert.ok(filters.some(([table, key, value]) => table === "external_presentation_sessions" && key === "delivery_id" && value === deliveryId));
});

test("audience API response contains no presenter guidance even when caller requests audience role", async () => {
  const safeSnapshot = helpers.buildExternalSnapshot({ resource: rawResource, organisationId: org, supabaseUrl, deliveryId, artworkPaths: { "0": `${deliveryId}/0.png` } });
  const route = load("app/api/external-presentations/[id]/view/route.ts", { "@/lib/externalPresentation.server": { liveAccess: async (_req, id, role) => role === "audience" ? { role, delivery: { id, snapshot: safeSnapshot, current_slide_index: 0, state_updated_at: "2026-12-02", expires_at: "2026-12-03" } } : null }, "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200, headers: init.headers }) } } });
  const response = await route.GET({ nextUrl: new URL(`https://ops.test/api?role=audience`) }, { params: Promise.resolve({ id: deliveryId }) });
  const serialized = JSON.stringify(response.body);
  assert.equal(response.status, 200);
  assert.equal(serialized.includes("Private: allow reflection"), false);
  assert.equal(serialized.includes("Teach a pause"), false);
  assert.equal(response.body.presentation.content.slides[0].slide_title, "Practice a pause");
});

test("audience cannot retrieve presenter payload by changing the view role", async () => {
  let requestedRole = "";
  const route = load("app/api/external-presentations/[id]/view/route.ts", { "@/lib/externalPresentation.server": { liveAccess: async (_req, _id, role) => { requestedRole = role; return role === "presenter" ? null : null; } }, "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200 }) } } });
  const response = await route.GET({ nextUrl: new URL("https://ops.test/api?role=presenter") }, { params: Promise.resolve({ id: deliveryId }) });
  assert.equal(requestedRole, "presenter");
  assert.equal(response.status, 401);
  assert.equal(JSON.stringify(response.body).includes("speaker_notes"), false);
});

test("server-held slide state is readable by audience but only writable by an authorised presenter", async () => {
  const written = [];
  let callerRole = "audience";
  const access = { delivery: { current_slide_index: 0, state_updated_at: "before", snapshot: { audience: { content: { slides: [{}, {}] } } } } };
  const query = { update(value) { written.push(value); Object.assign(access.delivery, { current_slide_index: value.current_slide_index, state_updated_at: value.state_updated_at }); return this; }, eq() { return this; }, is() { return this; }, gt() { return this; }, then(resolve) { resolve({ error: null }); } };
  const route = load("app/api/external-presentations/[id]/state/route.ts", {
    "@/lib/externalPresentation.server": { liveAccess: async (_req, _id, role) => role === callerRole ? access : null },
    "@/lib/supabaseAdmin": { supabaseAdmin: { from(table) { assert.equal(table, "external_presentation_deliveries"); return query; } } },
    "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200 }) } },
  });
  const ctx = { params: Promise.resolve({ id: deliveryId }) };
  const get = await route.GET({ headers: new Headers(), nextUrl: new URL("https://ops.test/api") }, ctx);
  assert.equal(get.status, 200);
  const deniedPost = await route.POST({ headers: new Headers({ origin: "https://ops.test", "content-type": "application/json" }), nextUrl: new URL("https://ops.test/api"), text: async () => JSON.stringify({ currentSlideIndex: 1 }) }, ctx);
  assert.equal(deniedPost.status, 401);
  assert.equal(written.length, 0);
  callerRole = "presenter";
  const post = await route.POST({ headers: new Headers({ origin: "https://ops.test", "content-type": "application/json" }), nextUrl: new URL("https://ops.test/api"), text: async () => JSON.stringify({ currentSlideIndex: 1 }) }, ctx);
  assert.equal(post.status, 200);
  assert.equal(written.length, 1);
  assert.equal(written[0].current_slide_index, 1);
  callerRole = "audience";
  const reconnected = await route.GET({ headers: new Headers(), nextUrl: new URL("https://ops.test/api") }, ctx);
  assert.equal(reconnected.body.currentSlideIndex, 1);
  callerRole = "presenter";
  const directReconnected = await route.GET({ headers: new Headers(), nextUrl: new URL("https://ops.test/api") }, ctx);
  assert.equal(directReconnected.status, 200);
  assert.deepEqual(Object.keys(directReconnected.body).sort(), ["currentSlideIndex", "stateUpdatedAt"]);
});

test("presenter direct-display endpoint returns audience-only slides and rejects audience capabilities", async () => {
  const snapshot = helpers.buildExternalSnapshot({ resource: rawResource, organisationId: org, supabaseUrl, deliveryId, artworkPaths: { "0": `${deliveryId}/0.png` } });
  let requestedRole = "";
  let authorised = true;
  const route = load("app/api/external-presentations/[id]/display/route.ts", {
    "@/lib/externalPresentation.server": { liveAccess: async (_req, id, role) => {
      requestedRole = role;
      return authorised && role === "presenter" ? { role, delivery: { id, snapshot, current_slide_index: 0, state_updated_at: "now", expires_at: "later" } } : null;
    } },
    "next/server": { NextResponse: { json: (body, init = {}) => ({ body, status: init.status || 200, headers: init.headers }) } },
  });
  const context = { params: Promise.resolve({ id: deliveryId }) };
  const request = { headers: new Headers({ cookie: "presenter-session" }) };
  const response = await route.GET(request, context);
  const serialized = JSON.stringify(response.body);
  assert.equal(requestedRole, "presenter");
  assert.equal(response.status, 200);
  assert.equal(response.body.presentation.content.slides[0].slide_title, "Practice a pause");
  assert.equal(serialized.includes("speaker_notes"), false);
  assert.equal(serialized.includes("Private: allow reflection"), false);
  assert.equal(serialized.includes("Teach a pause"), false);

  authorised = false;
  const audienceDenied = await route.GET({ headers: new Headers({ cookie: "audience-session" }) }, context);
  assert.equal(audienceDenied.status, 401);
  assert.equal(JSON.stringify(audienceDenied.body).includes("speaker_notes"), false);
});

test("direct slideshow mode uses presenter-authorised display data while audience mode stays read-only", () => {
  const source = fs.readFileSync("app/external-presentations/ExternalPlayer.tsx", "utf8");
  const directPage = fs.readFileSync("app/external-presentations/[id]/slideshow/page.tsx", "utf8");
  assert.match(directPage, /role="presenter" mode="direct"/);
  assert.match(source, /mode === "direct" \? "display"/);
  assert.match(source, /role === "audience" \|\| mode === "direct"/);
  assert.match(source, /mode === "direct" && <nav className=\{styles\.directControls\}/);
  assert.match(source, /onClick=\{\(\) => void navigate\(index \+ 1\)\}/);
  assert.match(source, /onClick=\{\(\) => void navigate\(index - 1\)\}/);
  assert.match(source, /role !== "presenter"\) return;/);
  assert.match(source, /guidance = role === "presenter" && mode !== "direct"/);
  assert.match(source, /mode === "direct" \? "display"/);
  assert.match(source, /displayWindow = window\.open\(`\/external-presentations/);
  assert.match(source, /credentials: "same-origin"/);
});

test("external presenter exposes private guidance modes and consultant brief without linking to Ops dashboard", () => {
  const source = fs.readFileSync("app/external-presentations/ExternalPlayer.tsx", "utf8");
  assert.match(source, /Novice · full script/);
  assert.match(source, /Professional · delivery cues/);
  assert.match(source, /Private consultant briefing/);
  assert.match(source, /consultantBrief && <details/);
  assert.doesNotMatch(source, /href=.*dashboard|Open Ops dashboard/i);
});

test("canonical Root Presenter links to scoped external delivery controls only in presenter mode", () => {
  const source = fs.readFileSync("app/dashboard/resources/canonical/[id]/CanonicalPlayer.tsx", "utf8");
  assert.match(source, /import ExternalDeliveryAction from "\.\.\/\.\.\/ExternalDeliveryAction"/);
  assert.match(source, /view === "presenter" && !fictionalDemo && <div[^>]*><ExternalDeliveryAction resourceId=\{resourceId\}/);
  assert.doesNotMatch(source, /ExternalDeliveryAction[^\n]*Audience/);
});

test("protected artwork route makes no storage request after expiry or revocation", async () => {
  let downloads = 0;
  const route = load("app/api/external-presentations/[id]/artwork/[index]/route.ts", {
    "@/lib/externalPresentation.server": { liveAccess: async () => null, PRIVATE_ART_BUCKET: "external-presentation-art" },
    "@/lib/supabaseAdmin": { supabaseAdmin: { storage: { from() { downloads++; return { download: async () => ({ data: null }) }; } } } },
    "next/server": { NextResponse: class extends Response {} },
  });
  const response = await route.GET({ headers: new Headers() }, { params: Promise.resolve({ id: deliveryId, index: "0" }) });
  assert.equal(response.status, 403);
  assert.equal(downloads, 0);
});

test("external presenter keyboard navigation matches the existing Ops slide controls", () => {
  const target = externalPlayer.presenterNavigationTarget;
  assert.equal(target(" ", 0, 8), 1);
  assert.equal(target("ArrowRight", 2, 8), 3);
  assert.equal(target("PageDown", 2, 8), 3);
  assert.equal(target("ArrowLeft", 2, 8), 1);
  assert.equal(target("PageUp", 2, 8), 1);
  assert.equal(target("Home", 4, 8), 0);
  assert.equal(target("End", 4, 8), 7);
  assert.equal(target("ArrowRight", 7, 8), 7);
  assert.equal(target("ArrowLeft", 0, 8), 0);
  assert.equal(target(" ", 0, 0), null);
  assert.equal(target("Enter", 0, 8), null);
});

test("audience fullscreen fits one current slide and keeps audience navigation presenter-controlled", () => {
  const source = fs.readFileSync("app/external-presentations/ExternalPlayer.tsx", "utf8");
  const css = fs.readFileSync("app/external-presentations/external-player.module.css", "utf8");
  assert.match(source, /role !== "presenter"\) return;/);
  assert.match(source, /ref=\{audienceStageRef\}/);
  assert.match(source, /stage\.requestFullscreen\(\)/);
  assert.match(source, /tabIndex=\{mode === "direct" \? 0 : undefined\}/);
  assert.match(source, /stage\.focus\(\{ preventScroll: true \}\)/);
  assert.match(source, /<SolutionSlide slide=\{audienceSlide\} index=\{index\} total=\{slides\.length\} \/>/);
  assert.match(css, /\.audienceStage:fullscreen/);
  assert.match(css, /aspect-ratio:\s*16\s*\/\s*9/);
  assert.match(css, /overflow:\s*hidden/);
  assert.match(css, /\.audienceStage:fullscreen \.slideFrame[\s\S]*?100dvh/);
});

test("external presenter layout keeps the current slide and private teaching guidance side by side on wide screens", () => {
  const source = fs.readFileSync("app/external-presentations/ExternalPlayer.tsx", "utf8");
  const css = fs.readFileSync("app/external-presentations/external-player.module.css", "utf8");
  assert.match(source, /className=\{styles\.presenterLayout\}/);
  assert.match(source, /className=\{styles\.presenterNotes\} aria-label="Private presenter notes"/);
  assert.match(css, /\.presenterLayout\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1\.7fr\) minmax\(19rem,\s*0\.8fr\)/);
  assert.match(css, /\.presenterNotes\s*\{[\s\S]*?max-height:[\s\S]*?overflow:\s*auto/);
  assert.match(css, /@media \(max-width:\s*900px\)/);
});

test("migration keeps delivery tables private and access expiry/revocation server-enforced", () => {
  const sql = fs.readFileSync("supabase/migrations/20261202170000_external_presentation_delivery.sql", "utf8");
  for (const name of ["external_presentation_deliveries", "external_presentation_capabilities", "external_presentation_sessions"]) {
    assert.match(sql, new RegExp(`alter table public\\.${name} enable row level security`, "i"));
  }
  assert.match(sql, /on public\.external_presentation_deliveries\(organisation_id, source_resource_id\) where active/i);
  assert.match(sql, /c\.expires_at > now\(\)/i);
  assert.match(sql, /d\.expires_at > now\(\)/i);
  assert.match(sql, /v_cap\.redeemed_at is not null then return/i);
  assert.match(sql, /for update/i);
  assert.match(sql, /values \('external-presentation-art', 'external-presentation-art', false\)/i);
  assert.match(sql, /do \$preflight\$[\s\S]*?raise exception[\s\S]*?resource_library\(id\)/i);
  assert.match(sql, /unexpected identity or public visibility/i);
  assert.match(sql, /on conflict \(id\) do nothing/i);
  assert.doesNotMatch(sql, /on conflict \(id\) do update set public/i);
  assert.match(sql, /revoke all on function public\.redeem_external_presentation_capability\(text, text, text\) from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.redeem_external_presentation_capability\(text, text, text\) to service_role/i);
  assert.doesNotMatch(sql, /\b(drop|delete\s+from)\b/i);
});
