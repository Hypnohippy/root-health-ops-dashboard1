import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const captured = { requests: [], providerCalls: 0, sparseGuidance: false, providerError: null, planCandidate: null };
const mockPresenterNotes = (slideNumber, scenario) => {
  const timing = slideNumber <= 4 ? 8 : 7;
  const participation = timing === 8 ? 3 : 2;
  const script = "Begin by naming what the slide is helping the group notice. In plain language, explain the key idea before using any technical term. In a hotel shift, this could be a busy arrival period, a late guest request, or a handover between teams. For example, a supervisor might pause to check who is available before promising that a task will be completed. Explain why that check matters: it separates what is known from what still needs confirming. Connect the explanation to the learning goal rather than presenting it as a diagnosis or a guaranteed solution. Give the audience a short moment to think, then use the fictional example to show how one practical choice might help. Make clear that people can have different experiences and that nobody needs to disclose personal health information. Check understanding with an open question, acknowledge more than one reasonable answer, and invite the group to choose a small next step that fits their role and the support available at work. Close by summarising the practical choice and naming what information or local process would help if the answer is uncertain.";
  return [
    `Teaching script: ${script}`,
    "Background knowledge: Explain unfamiliar terms using everyday language. A work pattern can affect a person's opportunity to rest, but it does not predict an individual's health or performance. Keep the distinction clear.",
    `Workplace examples: Use this fictional hotel case: ${scenario}. The roles and events are teaching examples, not findings about a real workforce.`,
    "Facilitation: State the purpose and that participation is optional. Give pairs two minutes to identify one practical response, then invite a general observation and summarise the learning without asking for personal disclosures.",
    "Questions and responses: Audience question: What if this is difficult during a busy shift? Plausible response: Start with the safest practical step available and involve the appropriate supervisor. Follow-up prompt: Who can help make that step workable?",
    `Timing: Total: ${timing} min; Teaching: 2 min; Participation: ${participation} min; Discussion: 3 min.`,
    "Transition: We have identified one practical choice and its limits. Next, connect that idea to the following learning point and invite the group to consider when it may be useful.",
    "Presenter safeguards: Do not present an example as a measured workforce finding or make clinical claims. If someone shares a sensitive concern, thank them, do not probe in the group, and signpost to their normal workplace support route.",
  ].join("\n\n");
};
const mockTeachingDesign = (slideNumber, scenario) => ({
  learning_objective: `Learners can practise a relevant response to ${scenario}.`,
  commissioning_rationale: `The commissioning brief asks this audience to work with ${scenario.toLowerCase()} in its own setting.`,
  commissioning_anchor: scenario.startsWith("Handover") ? "rotating shifts" : "management pressure",
  teaching_approach: `Use a brief fictional worked example of ${scenario.toLowerCase()}, followed by a role-relevant discussion.`,
  key_concepts: ["Work context", "Practical response"],
  practical_skill: `Identify one practical next step for ${scenario.toLowerCase()}.`,
  workplace_examples: [`A fictional workplace example shows how ${scenario.toLowerCase()} may arise without claiming it describes a real employee.`],
  activity: { type: "discussion", purpose: `Apply the learning about ${scenario.toLowerCase()}.`, instructions: "Introduce the fictional case, invite pairs to discuss one practical response, and let participants pass.", debrief: "Invite a general observation and summarise what the example can and cannot establish." },
  artwork_direction: `Create a distinct editorial illustration that explains ${scenario.toLowerCase()} through a concrete workplace scene.`,
  composition: { artwork_placement: "panel", text_safe_area: "Keep editable text in a clear left column and the artwork in a separate right panel.", contrast_treatment: "Use the established paper field behind dark text and preserve strong contrast." },
  private_guidance: {
    teaching_script: captured.sparseGuidance ? `Short note about ${scenario}.` : `Today we are considering ${scenario.toLowerCase()} in the context of the work people do. In plain language, the useful question is what information a team needs before it chooses a response. Use the fictional example on screen to make that question concrete, and explain that it is an illustration rather than a finding about this audience. Ask participants to notice which practical details matter and which remain unknown. Allow a brief pause, then invite one optional observation from the group. Close by connecting the observation to the learning objective and the available workplace support, without suggesting that one individual action can resolve a wider staffing or scheduling issue. A useful way to teach this is to separate what the team has directly observed from what it is assuming. For instance, a delayed task may reflect competing demands, a missing handover, or an unavailable colleague; the example alone cannot tell us which explanation is true. Encourage learners to ask a respectful, practical question before deciding what to do. Give them time to consider what could be changed locally and what needs a manager or established process. Summarise the choice, its limits, and one next step that fits the role.`,
    background_knowledge: "Explain the relevant idea in everyday terms before using specialist language. A work example can prompt discussion, but it does not establish an individual's health or predict an outcome.",
    facilitation: "Introduce the fictional example, invite pairs to discuss one practical response, allow people to pass, then close with a short summary of the learning.",
    discussion: { question: "What would the team need to understand before choosing a response?", likely_response: "Participants may identify timing, roles, available support or information that is still missing.", follow_up: "Which part can the team influence, and what may need a manager or established process?" },
    timing: { total: slideNumber <= 4 ? 8 : 7, teaching: 2, participation: slideNumber <= 4 ? 3 : 2, discussion: 3 },
    transition: "We have connected the example to a practical question. Next, we will use that idea in a different part of the learning progression.",
    safeguards: "Treat this as a fictional teaching example, not evidence or policy. If a sensitive concern is raised, do not probe; explain uncertainty and signpost the relevant workplace support or procedure.",
  },
});
function loadTs(file, mocks, cache = new Map()) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const compiledModule = { exports: {} }; cache.set(absolute, compiledModule);
  const source = fs.readFileSync(absolute, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const localRequire = (name) => {
    if (mocks[name]) return mocks[name];
    if (name.startsWith("@/lib/presentationCanonical/")) return loadTs(path.resolve("lib/presentationCanonical", `${name.split("/").at(-1)}.ts`), mocks, cache);
    if (name.startsWith("./")) return loadTs(path.resolve(path.dirname(absolute), `${name}.ts`), mocks, cache);
    return require(name);
  };
  new Function("require", "module", "exports", output)(localRequire, compiledModule, compiledModule.exports);
  return compiledModule.exports;
}

class FakeOpenAI {
  constructor() {
    this.responses = { create: async request => {
      captured.providerCalls++;
      captured.requests.push(request);
      if (captured.providerError) throw captured.providerError;
      if (request.text?.format?.name === "root_educational_plan_v2") {
        return { output_text: JSON.stringify(captured.planCandidate), usage: { input_tokens: 120, output_tokens: 80, total_tokens: 200 } };
      }
      const prompt = request.input.map(item => item.content).join("\n");
      const isShiftBrief = prompt.includes("rotating shifts");
      const scenario = isShiftBrief ? "Handover and recovery-window case" : "Manager response and workload voice case";
      const chosenLayout = isShiftBrief ? "framework" : "exercise";
      return { output_text: JSON.stringify({ title: "Recovery at work", objective: "Practise supportive approaches", audience_takeaway: "Use a relevant workplace example", presentation_style: "Calm", closing_invitation: "", educational_plan: { brief_interpretation: `The request is shaped by ${scenario.toLowerCase()}, as reported in the fictional brief.`, audience_needs: "The audience needs plain-language teaching and a role-relevant chance to practise.", instructional_rationale: "A worked example and discussion fit the selected knowledge level and workplace context.", evidence_boundaries: "The concern is employer-reported context; examples are fictional and no employee-level evidence was provided.", learning_objectives: ["Recognise the work context", "Practise a useful response"] }, slides: Array.from({ length: 8 }, (_, i) => ({ slide_title: i === 1 ? scenario : `Learning point ${i + 1}`, slide_goal: "Practise the selected response", bullets: [scenario, "Discuss a practical next step"], speaker_notes: captured.sparseGuidance ? `Short note for ${scenario}` : mockPresenterNotes(i + 1, scenario), audience_prompt: "What would you try?", visual_direction: `Slide-specific composition: ${scenario}`, image_prompt: `Subject-specific artwork, no text: ${scenario}, slide ${i + 1}`, layout: i === 1 ? chosenLayout : i === 0 ? "hero" : "framework", educational_design: mockTeachingDesign(i + 1, scenario) })) }) };
    } };
  }
}
const tenantWrap = handler => async request => handler(request, { organisationId: "synthetic-org", messages: [] });
const mocks = {
  "@/lib/tenantRoute.server": { withTenantRoute: tenantWrap },
  "next/server": { NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status || 200, headers: { "content-type": "application/json" } }) } },
  openai: { __esModule: true, default: FakeOpenAI },
  "@/lib/usage": { logUsageForOrganisation: async () => {}, getMonthlyUsageForOrganisation: async () => 0, getPlanLimit: () => 100, getCurrentOrganisationPlan: async () => "founder" },
};

process.env.OPENAI_API_KEY = "synthetic-test-only";
process.env.NEXT_PUBLIC_CANONICAL_PRESENTATION_ENABLED = "true";
const route = loadTs("app/api/ai/presentation-outline/route.ts", mocks);

async function invoke(body) {
  return route.POST(new Request("http://local.test/api/ai/presentation-outline", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

test("canonical generation requires aggregate-context confirmation before provider invocation", async () => {
  const before = captured.providerCalls;
  const response = await invoke({ canonicalPresentationVersion: "root-presentation/1", topic: "Recovery", notes: "Synthetic context" });
  assert.equal(response.status, 400);
  assert.equal(captured.providerCalls, before);
});

test("authenticated Creator sends distinct fictional organisational concerns into teaching generation", async () => {
  const before = captured.requests.length;
  const shared = { canonicalPresentationVersion: "root-presentation/1", aggregateContextConfirmed: true, topic: "Recovery at work", goal: "Support practical recovery", audience: "workplace managers", duration: "60 minutes", instructorType: "educator", learnerAudience: "staff", deliveryContext: "workshop", fillLevel: "ready" };
  const harbour = await invoke({ ...shared, audienceKnowledgeLevel: "beginner", notes: "Harbour Studio reports rotating shifts and short recovery windows; teach handover and break-planning practice using a fictional case." });
  const willow = await invoke({ ...shared, audienceKnowledgeLevel: "experienced", notes: "Willow Care reports management pressure and reluctance to raise workload concerns; teach manager response using a fictional case." });
  assert.equal(harbour.status, 200, JSON.stringify(await harbour.clone().json()));
  assert.equal(willow.status, 200);
  const calls = captured.requests.slice(before);
  assert.equal(calls.length, 2);
  const firstPrompt = calls[0].input.map(item => item.content).join("\n");
  const secondPrompt = calls[1].input.map(item => item.content).join("\n");
  assert.match(firstPrompt, /Harbour Studio reports rotating shifts and short recovery windows/);
  assert.match(firstPrompt, /teach handover and break-planning practice/);
  assert.match(secondPrompt, /Willow Care reports management pressure and reluctance/);
  assert.match(secondPrompt, /teach manager response/);
  assert.match(firstPrompt, /Assume little prior knowledge/);
  assert.match(secondPrompt, /nuanced workplace scenarios/);
  assert.notEqual(firstPrompt, secondPrompt);
  const firstDeck = await harbour.json(); const secondDeck = await willow.json();
  assert.match(firstDeck.presentation.slides[1].slide_title, /Handover and recovery-window/);
  assert.match(secondDeck.presentation.slides[1].slide_title, /Manager response and workload voice/);
  assert.equal(firstDeck.presentation.slides[1].layout, "framework");
  assert.equal(secondDeck.presentation.slides[1].layout, "exercise");
  assert.notEqual(firstDeck.presentation.slides[1].layout, secondDeck.presentation.slides[1].layout);
  const format = calls[0].text.format;
  const slideSchema = format.schema.properties.slides.items;
  assert.deepEqual(slideSchema.properties.layout.enum, ["hero", "divider", "framework", "evidence", "exercise", "summary"]);
  assert.ok(slideSchema.required.includes("layout"));
  assert.match(firstPrompt, /select its layout independently/);
  assert.match(firstPrompt, /teaching purpose, the commissioning brief, audience knowledge, the amount and hierarchy of content/);
  assert.match(firstPrompt, /intended subject\/focal placement/);
  assert.match(firstPrompt, /Do not use a fixed layout sequence or infer layout from slide order or title/);
});

test("ready canonical generation is withheld when notes fail novice-guidance completeness", async () => {
  captured.sparseGuidance = true;
  const response = await invoke({
    canonicalPresentationVersion: "root-presentation/1", aggregateContextConfirmed: true,
    topic: "Recovery at work", goal: "Support practical recovery", audience: "hotel teams",
    duration: "60 minutes", fillLevel: "ready", notes: "Fictional shift recovery context only.",
  });
  captured.sparseGuidance = false;
  const body = await response.json();
  assert.equal(response.status, 422);
  assert.equal(body.success, false);
  assert.equal(body.educationalPlanReadiness.status, "needs-revision");
  assert.ok(body.educationalPlanReadiness.issues.some(issue => issue.slide === 1 && issue.field === "teaching_script"));
});

test("units provider failures return bounded diagnostics without raw provider details", async () => {
  captured.providerError = Object.assign(new Error("secret-bearing provider detail must not escape"), { status: 429, code: "insufficient_quota" });
  const response = await invoke({
    canonicalPresentationVersion: "root-presentation/2", canonicalStage: "units", aggregateContextConfirmed: true,
    topic: "Fictional hotel recovery", goal: "Support practical recovery", audience: "synthetic hotel staff", duration: "60 minutes",
    notes: "Fictional commissioning context only.", diagnosticTag: "fictional-test", unitNumbers: [1], educationalPlan: { units: [{ unit_number: 1 }] },
  });
  captured.providerError = null;
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.failure.operation, "units");
  assert.equal(body.failure.category, "provider_rate_limit_or_quota");
  assert.equal(body.failure.status, 429);
  assert.equal(body.failure.errorClass, "OtherError");
  assert.match(body.failure.requestId, /^[0-9a-f-]{36}$/i);
  assert.doesNotMatch(JSON.stringify(body), /secret-bearing|insufficient_quota/);
});

test("plan provider failures log and return safe correlated diagnostics", async () => {
  const previousError = console.error;
  const safeLogs = [];
  console.error = (...args) => safeLogs.push(args);
  captured.providerError = Object.assign(new Error("private request details must not escape"), { status: 401, apiKey: "do-not-log-this" });
  let response;
  try {
    response = await invoke({
      canonicalPresentationVersion: "root-presentation/2", canonicalStage: "plan", aggregateContextConfirmed: true,
      topic: "Fictional workshop", goal: "Support managers", audience: "fictional audience", duration: "90 minutes",
      notes: "Fictional brief only.",
    });
  } finally {
    captured.providerError = null;
    console.error = previousError;
  }
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.failure.operation, "plan");
  assert.equal(body.failure.category, "provider_authentication");
  assert.equal(body.failure.status, 401);
  assert.equal(body.failure.errorClass, "OtherError");
  assert.match(body.failure.requestId, /^[0-9a-f-]{36}$/i);
  assert.equal(safeLogs.length, 1);
  assert.equal(safeLogs[0][0], "Canonical presentation provider request failed");
  assert.deepEqual(safeLogs[0][1], {
    requestId: body.failure.requestId,
    operation: "plan",
    category: "provider_authentication",
    status: 401,
    errorClass: "OtherError",
  });
  assert.doesNotMatch(JSON.stringify({ body, safeLogs }), /private request details|do-not-log-this|apiKey/);
});

test("provider transport diagnostics expose only allowlisted network and TLS codes", async () => {
  const shared = { canonicalPresentationVersion: "root-presentation/2", canonicalStage: "plan", aggregateContextConfirmed: true, topic: "Fictional hotel recovery", duration: "60 minutes", requestedSlideCountRange: { minimum: 6, maximum: 8 } };
  captured.providerError = Object.assign(new Error("private network detail must not escape"), { cause: Object.assign(new Error("secret-bearing nested detail"), { code: "ENOTFOUND" }) });
  const networkResponse = await invoke(shared);
  const networkBody = await networkResponse.json();
  assert.equal(networkBody.failure.category, "network_or_timeout");
  assert.equal(networkBody.failure.transportCode, "ENOTFOUND");
  assert.equal(networkBody.failure.status, null);
  assert.doesNotMatch(JSON.stringify(networkBody), /private network detail|secret-bearing nested detail/);

  captured.providerError = Object.assign(new Error("private TLS detail must not escape"), { cause: Object.assign(new Error("secret-bearing certificate detail"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" }) });
  const tlsResponse = await invoke(shared);
  const tlsBody = await tlsResponse.json();
  captured.providerError = null;
  assert.equal(tlsBody.failure.category, "tls_validation_failure");
  assert.equal(tlsBody.failure.transportCode, "ERR_TLS_CERT_ALTNAME_INVALID");
  assert.doesNotMatch(JSON.stringify(tlsBody), /private TLS detail|secret-bearing certificate detail/);
});

test("invalid teaching batches are rejected before making a provider call", async () => {
  const before = captured.providerCalls;
  const response = await invoke({
    canonicalPresentationVersion: "root-presentation/2", canonicalStage: "units", aggregateContextConfirmed: true,
    topic: "Fictional hotel recovery", goal: "Support practical recovery", audience: "synthetic hotel staff", duration: "60 minutes",
    notes: "Fictional commissioning context only.", unitNumbers: [], educationalPlan: { units: [] },
  });
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.error, "Teaching units must be requested in consecutive batches of one or two.");
  assert.equal(captured.providerCalls, before);
});

test("explicit slide-count range is included in plan design and enforced before unit generation", async () => {
  const makePlan = count => ({
    brief_interpretation: "The fictional hotel brief describes rotating shifts and unpredictable guest demands.",
    audience_needs: "This team needs plain-language teaching and practical choices that fit busy shifts.",
    instructional_rationale: "Short worked examples and optional practice fit the requested beginner audience.",
    evidence_boundaries: "The concerns are employer-reported; examples are fictional and no employee data was supplied.",
    learning_objectives: ["Recognise work pressures that can disrupt recovery", "Choose a supportive communication step"],
    units: Array.from({ length: count }, (_, i) => ({ unit_number: i + 1, purpose: `Purpose for distinct learning unit ${i + 1}`, learning_objective: `Explain and apply learning point ${i + 1} in context`, approach: "Use a brief explanation and a role-relevant example", rationale: "This teaching choice responds to the hotel shift context", activity_type: "none", minutes: Math.floor(60 / count) })),
  });
  const shared = { canonicalPresentationVersion: "root-presentation/2", canonicalStage: "plan", aggregateContextConfirmed: true, topic: "Fictional hotel recovery", goal: "Support hotel teams", audience: "synthetic hotel staff", duration: "60 minutes", notes: "Fictional commissioning context only.", requestedSlideCountRange: { minimum: 6, maximum: 8 } };
  captured.planCandidate = makePlan(6);
  const response = await invoke(shared);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.educationalPlan.units.length, 6);
  assert.equal(captured.requests.at(-1).model, "gpt-6.2-astra");
  assert.deepEqual(captured.requests.at(-1).reasoning, { effort: "high" });
  assert.equal(captured.requests.at(-1).max_output_tokens, 8000);
  assert.equal(body.usage.model, "gpt-6.2-astra");
  assert.equal(body.usage.estimatedCostUsd, 0.00416);
  assert.match(captured.requests.at(-1).input.map(item => item.content).join("\n"), /explicitly asks for 6–8 slides/);
  assert.equal(captured.requests.at(-1).text.format.schema.properties.units.minItems, 6);
  assert.equal(captured.requests.at(-1).text.format.schema.properties.units.maxItems, 8);
  captured.planCandidate = makePlan(4);
  const shortPlan = await invoke(shared);
  const shortBody = await shortPlan.json();
  assert.equal(shortPlan.status, 422);
  assert.equal(shortBody.usage.estimatedCostUsd, 0.00416, "rejected provider output still reports its usage");
  assert.ok(shortBody.assessment.issues.some(issue => issue.field === "requested_slide_count"));
  const flexibleBrief = { ...shared }; delete flexibleBrief.requestedSlideCountRange;
  const flexiblePlan = await invoke(flexibleBrief);
  const flexibleBody = await flexiblePlan.json();
  assert.equal(flexiblePlan.status, 200);
  assert.equal(flexibleBody.educationalPlan.units.length, 4);
  assert.equal(captured.requests.at(-1).text.format.schema.properties.units.minItems, 4);
  assert.equal(captured.requests.at(-1).text.format.schema.properties.units.maxItems, 10);
  captured.planCandidate = null;
});

test("malformed slide-count ranges are rejected before making a provider call", async () => {
  const before = captured.providerCalls;
  const response = await invoke({ canonicalPresentationVersion: "root-presentation/2", canonicalStage: "plan", aggregateContextConfirmed: true, topic: "Fictional topic", duration: "60 minutes", requestedSlideCountRange: { minimum: 2, maximum: 12 } });
  assert.equal(response.status, 400);
  assert.equal(captured.providerCalls, before);
});

test("canonical generation prompt preserves V2 evaluation ownership and forbids causal claims", async () => {
  await invoke({ canonicalPresentationVersion: "root-presentation/1", aggregateContextConfirmed: true, topic: "Recovery", goal: "Teach manager skills", notes: "Only synthetic aggregated concerns." });
  const prompt = captured.requests.at(-1).input.map(item => item.content).join("\n");
  assert.match(prompt, /Root Health V2 owns those activities/);
  assert.match(prompt, /Do not add employee check-ins/);
  assert.match(prompt, /never report them as achieved outcomes/);
  assert.match(prompt, /Never invent workforce findings/);
});

test("Resources launches one canonical Root presenter/audience pair and retains legacy controls for older records", () => {
  const source = fs.readFileSync("app/dashboard/resources/page.tsx", "utf8");
  assert.match(source, /CANONICAL_PRESENTATION_ENABLED && \(selected as Resource\)\.content\?\.canonical_educational_plan\s*\?/);
  assert.match(source, /view=presenter&organisationId=/);
  assert.match(source, /view=audience&organisationId=/);
  assert.match(source, /Open Root Presenter View/);
  assert.match(source, /Open Root Audience View/);
  assert.match(source, /Open presenter console/);
  assert.match(source, /Open audience screen/);
  assert.doesNotMatch(source, /Open canonical presenter pilot/);
  assert.doesNotMatch(source, /fictional-hospitality-acceptance/);
});
