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
  const compiledModule = { exports: {} };
  cache.set(file, compiledModule);
  const output = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const localRequire = name => {
    if (mocks[name]) return mocks[name];
    if (name.startsWith("@/lib/presentationCanonical/")) return loadTs(path.resolve("lib/presentationCanonical", `${name.split("/").at(-1)}.ts`), cache, mocks);
    if (name.startsWith("./")) return loadTs(path.resolve(path.dirname(file), `${name}.ts`), cache, mocks);
    return require(name);
  };
  new Function("require", "module", "exports", output)(localRequire, compiledModule, compiledModule.exports);
  return compiledModule.exports;
}

const guidance = loadTs("lib/presentationCanonical/teachingGuidance.ts");

const sections = [
  "Teaching script: When a busy shift begins, fatigue can make it harder to notice small changes in concentration. This is a normal response to disrupted rest, not a personal failing. In plain terms, the body needs enough time to recover between periods of work, and changing shift times can make that harder to achieve. For example, imagine a receptionist who finishes late after resolving a guest complaint, then returns early to handle a busy check-in. We are not judging that person's performance or making a health assessment. We are noticing how the work pattern and the guest demand can combine. Ask the group to think about one ordinary work cue that tells them a shift is becoming demanding. They may choose a slower handover, losing track of a task, or feeling less patient. Thank people for practical observations, and remind them that a single cue does not explain everything; it is a prompt to pause and consider what support or cover might help. Fatigue is not a character flaw; it is a signal that attention and effort can be affected by sleep and working demands. A late reception shift followed by an early check-in can leave too little recovery, especially when breaks are interrupted. The useful question is not whether someone should simply try harder, but what safe adjustment, clearer handover, or manager support may be possible. This is an educational example, not a claim about Harbourlight staff.",
  "Background knowledge: Circadian rhythm means the body's roughly 24-hour pattern for sleep and alertness. Rotating shifts can ask a person to work when their body expects sleep; this can affect alertness, but it does not predict any individual's health.",
  "Workplace examples: A receptionist finishing a late shift may need to hand over an unresolved room request while the morning team is arriving. This is a fictional practice example, not a report about the commissioning workforce.",
  "Facilitation: Introduce the reflection as optional and allow people to pass. Give pairs two minutes to identify one work cue, then invite one general learning point without asking anyone to share personal health details.",
  "Questions and responses: Audience question: What if the guest queue is too long to take a pause? Plausible response: A short pause may not be possible at that moment, so the team can agree a safe cover point. Follow-up prompt: Who could coordinate cover when demand rises?",
  "Timing: Total: 8 min; Teaching: 2 min; Participation: 3 min; Discussion: 3 min.",
  "Transition: We have named how disrupted rest can affect attention. Next, we will use that idea to notice early signals during a demanding guest interaction.",
  "Presenter safeguards: Keep the discussion educational and voluntary. Do not diagnose fatigue or promise that a technique will prevent harm. If someone raises a personal concern, thank them, avoid exploring it in the group, and point them to their usual manager or support route.",
].join("\n\n");

function completeFixture() {
  const durations = [8, 8, 8, 8, 7, 7, 7, 7];
  return durations.map((total, index) => ({
    speaker_notes: sections.replace("Total: 8 min; Teaching: 2 min; Participation: 3 min; Discussion: 3 min.", `Total: ${total} min; Teaching: 2 min; Participation: ${total === 8 ? 3 : 2} min; Discussion: 3 min.`),
    slide_title: `Hospitality learning point ${index + 1}`,
  }));
}

test("parses labelled guidance for separate presenter-console sections", () => {
  const parsed = guidance.parsePresenterGuidance(sections);
  assert.deepEqual(parsed.map(section => section.title), guidance.PRESENTER_GUIDANCE_SECTIONS);
  assert.match(parsed[0].content, /This is a normal response/);
});

test("flags the saved hospitality deck's short summary-style notes as not ready", () => {
  const oldNotes = [
    "Let's start by understanding fatigue. It can manifest in various ways, from emotional exhaustion to decreased physical stamina. In a hotel environment, where staff are constantly interacting with guests, fatigue can significantly impact service quality and staff well-being.",
    "As hotel teams, you are likely familiar with the unique challenges that come from rotating shifts and high guest expectations. These stressors not only affect your well-being but also impact team dynamics. Acknowledging these challenges is crucial for long-term wellness.",
    "Recognizing your personal stress signals is vital. These can vary greatly from one person to another. Taking time to reflect on how your body and mind respond to stressors can help you catch these feelings early and act accordingly.",
    "Effective handover routines are crucial in providing continuity of service. Each team member plays a role in ensuring that important details are communicated, fostering a smoother transition and reducing stress for incoming staff.",
    "Micro-recovery techniques are quick and can be seamlessly integrated into your workday. Simple practices such as deep breathing or brief stretches can rejuvenate your energy and enhance focus.",
    "Setting personal boundaries is essential to maintaining your well-being. It’s important to know your limits and communicate openly with your team about what you can handle, promoting a healthier workplace environment.",
    "It’s crucial to foster a culture where staff feel comfortable escalating concerns. Open communication with management about workload and stressors can lead to better support systems within the team.",
    "In closing, I encourage you all to take the practices we've discussed today and integrate them into your daily routine. Even small changes can have a positive impact on your wellbeing and that of your colleagues.",
  ].map(speaker_notes => ({ speaker_notes }));
  const result = guidance.assessPresenterGuidance(oldNotes, "60 minutes");
  assert.equal(result.complete, false);
  assert.equal(result.slideCount, 8);
  assert.ok(result.issues.length > 20);
  assert.ok(result.issues.some(issue => issue.slide === 4 && issue.section === "Facilitation"));
});

test("requires complete sections and realistic per-slide and workshop timing", () => {
  const result = guidance.assessPresenterGuidance(completeFixture(), "60 minutes");
  assert.equal(result.complete, true, JSON.stringify(result.issues));
  assert.equal(result.allocatedMinutes, 60);
  const bad = completeFixture();
  bad[0].speaker_notes = bad[0].speaker_notes.replace("Participation: 3 min", "Participation: 9 min");
  const failed = guidance.assessPresenterGuidance(bad, "60 minutes");
  assert.equal(failed.complete, false);
  assert.ok(failed.issues.some(issue => issue.slide === 1 && issue.section === "Timing"));
});

test("guidance quality gate rejects personal disclosure prompts without imposing an industry method", () => {
  const personal = completeFixture();
  personal[0].speaker_notes = personal[0].speaker_notes.replace("Give pairs two minutes to identify one work cue", "Ask everyone to close their eyes and recall a time they felt fatigued");
  const personalResult = guidance.assessPresenterGuidance(personal, "60 minutes");
  assert.ok(personalResult.issues.some(issue => issue.section === "Facilitation" && /personal health|wellbeing disclosure/.test(issue.reason)));

  const methodFree = completeFixture()[3];
  methodFree.slide_title = "Safe Handover Routines";
  methodFree.speaker_notes = methodFree.speaker_notes.replace("The useful question is not whether someone should simply try harder", "Use the handover approach your organisation already follows. The useful question is not whether someone should simply try harder");
  const methodFreeResult = guidance.assessPresenterGuidance([methodFree], "8 minutes");
  assert.equal(methodFreeResult.issues.some(issue => /Situation.*Outstanding actions|five handover prompts|validated method/i.test(issue.reason)), false);
  assert.equal(methodFreeResult.issues.some(issue => /escalation deadline|waiting threshold/.test(issue.reason)), false);
});

test("spoken scripts are assessed for usable dialogue rather than a word-count target", () => {
  const script = Array.from({ length: 210 }, (_, i) => `spoken${i}`).join(" ");
  assert.equal(guidance.assessTeachingScript(`${script}.`, 2).complete, false); // one sentence is not a usable script
  const dialogue = Array.from({ length: 10 }, (_, i) => `This is a distinct spoken sentence number ${i + 1} that explains one practical hotel teaching point in plain language.`).join(" ");
  assert.equal(guidance.assessTeachingScript(dialogue, 1).complete, true);
  assert.equal(guidance.assessTeachingScript(dialogue, 2).complete, true);
});

test("plans a coherent full-workshop schedule with more time for interactive compositions", () => {
  const slides = ["hero", "divider", "framework", "exercise", "summary", "evidence", "framework", "summary"].map(layout => ({
    slide_title: "Synthetic learning point", slide_goal: "Teach and practise", bullets: [], audience_prompt: "Discuss one example", layout,
  }));
  const plan = guidance.planGuidanceTimings("60 minutes", slides);
  assert.equal(plan.reduce((sum, item) => sum + item.total, 0), 60);
  assert.ok(plan[3].total > plan[0].total);
  assert.ok(plan.every(item => item.teaching + item.participation + item.discussion === item.total));
  assert.ok(plan.every(item => item.teaching === 2));
  assert.ok(plan.every(item => !("minimum_script_words" in item)));
});

test("notes-only generation prompt preserves the brief and forbids outline or artwork regeneration", () => {
  const request = guidance.buildPresenterGuidancePrompt({
    presentationTitle: "A Steadier Shift",
    objective: "Support recovery across hotel shifts",
    audience: "Hotel supervisors and guest-facing staff",
    knowledgeLevel: "beginner",
    instructor: "Root educator",
    deliveryContext: "in person",
    duration: "60 minutes",
    requirements: "Disrupted breaks and difficult guest interactions.",
    evidenceContext: "Fictional commissioning brief only.",
    intendedOutcomes: "Practise a safe handover conversation.",
  }, [{ slide_title: "Safe handover", slide_goal: "Practise a clear handover", bullets: ["Share task", "Name next step"], audience_prompt: "What matters most?", layout: "exercise", planned_timing: { total: 10, teaching: 2, participation: 7, discussion: 1 } }]);
  assert.match(request.system, /little or no subject knowledge/);
  assert.match(request.system, /do not pad to a word target/i);
  assert.match(request.system, /separate audience_question, plausible_response and follow_up_prompt fields/);
  assert.match(request.system, /Teaching script.*Background knowledge.*Workplace examples/s);
  assert.match(request.system, /separate JSON field for each labelled section/i);
  assert.match(request.system, /Timing must reproduce the slide's planned_timing values exactly/i);
  assert.match(request.user, /planned_timing/);
  assert.match(request.user, /Disrupted breaks and difficult guest interactions/);
  assert.match(request.user, /Preserve the supplied slide content exactly/);
  assert.doesNotMatch(request.user, /generated_image_url|image_prompt/);
});

test("Resources exposes a notes-only action that patches speaker_notes without replacing the outline or art", () => {
  const page = fs.readFileSync("app/dashboard/resources/page.tsx", "utf8");
  const route = fs.readFileSync("app/api/ai/improve-presentation/route.ts", "utf8");
  const player = fs.readFileSync("app/dashboard/resources/canonical/[id]/CanonicalPlayer.tsx", "utf8");
  const css = fs.readFileSync("app/dashboard/resources/canonical/[id]/canonical-player.css", "utf8");
  assert.match(page, /Improve presenter guidance only/);
  assert.match(page, /speaker_notes: String\(data\.guidance\.slides\[index\]\?\.speaker_notes/);
  assert.match(page, /presenterGuidanceOnly: true/);
  assert.match(route, /body\?\.presenterGuidanceOnly === true/);
  assert.match(route, /PRESENTER_GUIDANCE_INCOMPLETE/);
  assert.match(player, /rp-guidance-scroll/);
  assert.match(css, /rp-guidance-scroll[^}]*overflow-y:auto/);
});

test("canonical new decks carry readiness status and block ready status when guidance is incomplete", () => {
  const route = fs.readFileSync("app/api/ai/presentation-outline/route.ts", "utf8");
  assert.match(route, /assessPresenterGuidance\(parsed\.slides \|\| \[\], duration\)/);
  assert.match(route, /noviceDeliveryReady: false/);
  assert.match(route, /fillLevel === "ready" && !guidanceAssessment\.complete/);
});

test("notes-only endpoint returns guidance only and verifies it before any save", async () => {
  let providerCalls = 0;
  let incomplete = false;
  let providerFailure = null;
  class MockOpenAI {
    constructor() {
      this.responses = { create: async request => {
        providerCalls += 1;
        if (providerFailure) throw providerFailure;
        const prompt = request.input.map(item => item.content).join("\n");
        assert.match(prompt, /preserve the supplied slide content exactly/i);
        assert.match(prompt, /do not pad to a word target/i);
        assert.match(prompt, /"planned_timing"/);
        assert.doesNotMatch(prompt, /must-not-be-sent/);
        assert.doesNotMatch(prompt, /private-tenant-profile-must-not-be-sent/);
        assert.equal(request.max_output_tokens, 16000);
        assert.deepEqual(request.text.format.schema.properties.slides.items.required, ["slide_number", "teaching_script", "background_knowledge", "workplace_examples", "facilitation", "audience_question", "plausible_response", "follow_up_prompt", "timing", "transition", "presenter_safeguards"]);
        const generated = completeFixture().map((slide, index) => {
          const parts = Object.fromEntries(guidance.parsePresenterGuidance(slide.speaker_notes).map(section => [section.title, section.content]));
          return {
            slide_number: index + 1,
            teaching_script: incomplete ? "Short summary only." : parts["Teaching script"],
            background_knowledge: incomplete ? "Short summary only." : parts["Background knowledge"],
            workplace_examples: incomplete ? "Short summary only." : parts["Workplace examples"],
            facilitation: incomplete ? "Short summary only." : parts.Facilitation,
            audience_question: incomplete ? "Short summary only." : "What if the guest queue is too long to take a pause?",
            plausible_response: incomplete ? "Short summary only." : "A pause may not be possible at that moment, so the team can agree a safe cover point.",
            follow_up_prompt: incomplete ? "Short summary only." : "Who could coordinate cover when demand rises?",
            timing: incomplete ? "Short summary only." : parts.Timing,
            transition: incomplete ? "Short summary only." : parts.Transition,
            presenter_safeguards: incomplete ? "Short summary only." : parts["Presenter safeguards"],
          };
        });
        return { output_text: JSON.stringify({ slides: generated }) };
      } };
    }
  }
  const mocks = {
    "@/lib/tenantRoute.server": { withTenantRoute: handler => async req => handler(req, { organisationId: "synthetic-org", messages: [{ role: "system", content: "private-tenant-profile-must-not-be-sent" }] }) },
    "@/lib/supabaseAdmin": { supabaseAdmin: {} },
    "next/server": { NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status || 200 }) } },
    openai: { __esModule: true, default: MockOpenAI },
  };
  process.env.OPENAI_API_KEY = "synthetic-test-only";
  const route = loadTs("app/api/ai/improve-presentation/route.ts", new Map(), mocks);
  const slides = Array.from({ length: 8 }, (_, index) => ({ slide_title: `Slide ${index + 1}`, slide_goal: "Explain one idea", bullets: ["One", "Two"], audience_prompt: "What do you notice?", layout: "framework", generated_image_url: "must-not-be-sent" }));
  const invoke = () => route.POST(new Request("http://local.test/api/ai/improve-presentation", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ presenterGuidanceOnly: true, title: "A Steadier Shift", objective: "Support hotel recovery", audience: "Hotel teams", audienceKnowledgeLevel: "beginner", duration: "60 minutes", requirements: "Fictional disrupted-break context", slides }),
  }));

  const response = await invoke();
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(providerCalls, 1);
  assert.equal(body.guidance.slides.length, 8);
  assert.equal(body.readiness.allocatedMinutes, 60);
  assert.equal(body.readiness.noviceDeliveryReady, false);
  assert.equal(body.readiness.status, "complete-needs-human-review");
  assert.equal(body.presentation, undefined);
  assert.equal(body.guidance.slides[0].slide_number, 1);

  incomplete = true;
  const rejected = await invoke();
  const rejectedBody = await rejected.json();
  assert.equal(rejected.status, 422);
  assert.equal(rejectedBody.code, "PRESENTER_GUIDANCE_INCOMPLETE");
  assert.equal(rejectedBody.guidance, undefined);
  assert.equal(rejectedBody.assessment.slideCount, 8);
  assert.equal(Number.isInteger(rejectedBody.assessment.issueCount), true);
  assert.equal(typeof rejectedBody.assessment.issueSections["Teaching script"], "number");
  assert.doesNotMatch(JSON.stringify(rejectedBody), /Short summary only\.|synthetic-test-only/);

  const logged = [];
  const originalConsoleError = console.error;
  console.error = (...args) => logged.push(args);
  try {
    providerFailure = Object.assign(new Error("must-not-be-returned"), { status: 429, code: "rate_limit_exceeded" });
    const failed = await invoke();
    const failedBody = await failed.json();
    assert.equal(failed.status, 503);
    assert.equal(failedBody.diagnostic.operation, "openai_responses_create");
    assert.equal(failedBody.diagnostic.category, "provider_rate_or_quota_limit");
    assert.equal(failedBody.diagnostic.status, 429);
    assert.doesNotMatch(JSON.stringify(failedBody), /must-not-be-returned|synthetic-test-only|Fictional disrupted-break context/);
    assert.doesNotMatch(JSON.stringify(logged), /must-not-be-returned|synthetic-test-only|Fictional disrupted-break context/);
    assert.match(logged[0][0], /^\[presenter-guidance\] \{/);
    const loggedDiagnostic = JSON.parse(logged[0][0].slice("[presenter-guidance] ".length));
    assert.deepEqual(Object.keys(loggedDiagnostic).sort(), ["category", "operation", "requestId", "status"]);
    assert.equal(loggedDiagnostic.category, "provider_rate_or_quota_limit");
  } finally {
    console.error = originalConsoleError;
  }
});

test("saved-resource script-only action reads one tenant-owned slide and returns no regenerated guidance fields", async () => {
  const script = [
    "Before we practise the handover, think of it as passing on the next safe action, not repeating every detail of the whole shift.",
    "At a hotel, this might be a guest waiting for a cot, a maintenance check still underway, or a room that is not yet ready.",
    "The arriving colleague needs to know what is already done, what remains, and who owns the next step.",
    "Clear information reduces guesswork for both the guest and the team.",
    "A simple sequence can help: say the current situation, name the immediate action, then agree who will follow through.",
    "For example, if housekeeping cannot release a room because a safety check is pending, the front desk needs a clear update and an expected time to check back.",
    "Avoid promising a guest a time unless the responsible colleague has confirmed it.",
    "The goal is not to blame the previous shift when a task remains open.",
    "Instead, make the work visible and identify what support is needed now.",
    "In a moment, we will practise a short handover using a fictional service situation.",
    "Listen for the three parts: what is happening, what needs to happen next, and who will take responsibility.",
    "After the exercise, we will compare approaches and discuss how supervisors can make time for this exchange during a busy changeover.",
  ].join(" ");
  const slides = Array.from({ length: 8 }, (_, index) => ({
    slide_title: index === 3 ? "Safe Handover Routines" : `Synthetic slide ${index + 1}`,
    slide_goal: "Practise a clear shift handover.", bullets: ["Share current situation", "Agree next action"],
    audience_prompt: "What does the next shift need to know?", layout: index === 3 ? "exercise" : "framework",
    speaker_notes: "Original notes retained as context.",
  }));
  const resource = { id: "synthetic-deck", organisation_id: "synthetic-org", title: "A Steadier Shift", content: {
    title: "A Steadier Shift", objective: "Support safe handovers", audience_takeaway: "Practise a clear next step.",
    canonical_source_brief: { version: 1, values: { audience: "Hotel supervisors", audienceKnowledgeLevel: "beginner", instructorType: "educator", deliveryContext: "workshop", duration: "60 minutes", requirements: "Fictional hotel guest and shift handover scenarios.", intendedOutcomes: "Practise safe handovers." } },
    slides,
  } };
  let queryOrg = null;
  class MockOpenAI {
    constructor() { this.responses = { create: async request => {
      const prompt = request.input.map(item => item.content).join("\n");
      assert.match(prompt, /Safe Handover Routines/);
      assert.match(prompt, /Fictional hotel guest and shift handover scenarios/);
      assert.match(prompt, /do not target or pad to a word count/i);
      assert.match(prompt, /Slide-specific teaching method/);
      assert.doesNotMatch(prompt, /Synthetic slide 1/);
      assert.equal(request.max_output_tokens, 1800);
      assert.deepEqual(request.text.format.schema.required, ["teaching_script"]);
      return { output_text: JSON.stringify({ teaching_script: script }) };
    } }; }
  }
  const mocks = {
    "@/lib/tenantRoute.server": { withTenantRoute: handler => req => handler(req, { organisationId: "synthetic-org" }) },
    "@/lib/supabaseAdmin": { supabaseAdmin: { from: table => {
      assert.equal(table, "resource_library");
      const query = { select() { return this; }, eq(field, value) { if (field === "organisation_id") queryOrg = value; return this; }, async maybeSingle() { return { data: resource, error: null }; } };
      return query;
    } } },
    "next/server": { NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status || 200, headers: init.headers }) } },
    openai: { __esModule: true, default: MockOpenAI },
  };
  process.env.OPENAI_API_KEY = "synthetic-test-only";
  const route = loadTs("app/api/ai/improve-presentation/route.ts", new Map(), mocks);
  const response = await route.POST(new Request("http://local.test/api/ai/improve-presentation", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ presenterTeachingScriptOnly: true, resourceId: "synthetic-deck", slideNumber: 4, teachingMethod: "Situation; Outstanding actions; Responsibility; Escalation; Confirmation. Do not invent a deadline." }),
  }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(queryOrg, "synthetic-org");
  assert.equal(body.slideNumber, 4);
  assert.equal(body.assessment.complete, true);
  assert.equal(body.teachingScript, script);
  assert.equal(body.guidance, undefined);
});

test("saved-slide guidance slice preserves the five-part hotel handover method and exact workshop timing without saving", async () => {
  const resource = {
    id: "synthetic-deck", organisation_id: "synthetic-org", title: "A Steadier Shift",
    content: {
      title: "A Steadier Shift", objective: "Practise safe hotel shift handovers", audience_takeaway: "Use a clear next step.",
      canonical_source_brief: { version: 1, values: { audience: "Hotel supervisors and guest-facing staff", audienceKnowledgeLevel: "beginner", instructorType: "educator", deliveryContext: "workshop", duration: "60 minutes", requirements: "Fictional hotel with interrupted breaks, guest requests and shift pressure.", intendedOutcomes: "Practise clear handovers without blaming colleagues." } },
      slides: Array.from({ length: 8 }, (_, index) => ({ slide_title: index === 3 ? "Safe Handover Routines" : `Hotel learning point ${index + 1}`, slide_goal: index === 3 ? "Practise an actionable shift handover." : "Learn one practical point.", bullets: ["Share what is happening", "Agree the next action"], audience_prompt: "What does the incoming colleague need to know?", layout: index === 3 ? "exercise" : "framework", speaker_notes: "Original short note retained as context." })),
    },
  };
  let teachingScript = [
    "Before we practise, I want to offer a simple five-part handover sequence. It is an illustrative workshop checklist to help us remember useful information; it is not hotel policy and it is not a scientifically validated method. Follow your employer’s actual procedures whenever they apply.",
    "The first step is Situation: name the guest or task and what is happening now, using only information the next colleague needs. Second, Outstanding actions: say clearly what is unfinished, what has already been tried, and any agreed time to check again. Third, Responsibility: identify who is taking the next action. A task without a named owner can be missed during a busy changeover.",
    "Fourth, Escalation: explain what might require a supervisor or another appropriate colleague, and how to reach them. Do not promise that every problem can be solved at the desk. Fifth, Confirmation: invite the receiving colleague to repeat the key action or ask a question, so both people can check they understood the same plan.",
    "Here is a fictional example. A guest in room 214 has reported that the bathroom tap is leaking. Maintenance has been contacted but has not yet confirmed an arrival time. The evening receptionist tells the morning colleague what the guest reported, that a maintenance request is still open, who will check for an update, which supervisor to contact if the leak worsens, and asks the colleague to confirm the follow-up. No one promises a repair time that has not been confirmed.",
    "We will now practise that sequence with a made-up hotel situation. Listen for all five parts, and remember that a concise, accurate handover is more useful than a long account that leaves the next action unclear. If new information arrives, pass on the update through the normal hotel process rather than assuming the earlier plan remains current.",
  ].join(" ");
  assert.equal(guidance.assessTeachingScript(teachingScript, 2).complete, true, JSON.stringify(guidance.assessTeachingScript(teachingScript, 2)));
  let queryOrg = null;
  let providerPrompt = "";
  class MockOpenAI {
    constructor() { this.responses = { create: async request => {
      providerPrompt = request.input.map(item => item.content).join("\n");
      assert.equal(request.max_output_tokens, 8000);
      assert.deepEqual(request.text.format.schema.properties.slides.items.required, ["slide_number", "teaching_script", "background_knowledge", "workplace_examples", "facilitation", "audience_question", "plausible_response", "follow_up_prompt", "timing", "transition", "presenter_safeguards"]);
      return { output_text: JSON.stringify({ slides: [{ slide_number: 4, teaching_script: teachingScript, background_knowledge: "A handover is a short exchange that helps colleagues continue unfinished work. Naming an owner and next check makes responsibility clear; it does not guarantee that a task will be completed or replace local procedures.", workplace_examples: "A fictional room-maintenance request remains open at shift change while the guest is waiting. The front desk shares what is known and who will check for an update.", facilitation: "Introduce a fictional guest request, then place participants in pairs. Give them three minutes to practise passing it on using all five steps. Spend one minute hearing one example and naming what was clear.", audience_question: "Which part of this handover would be easiest to miss during a busy arrival period?", plausible_response: "The named owner or escalation point may be omitted when several requests are waiting.", follow_up_prompt: "What short confirmation question could reveal that omission?", timing: "Do not alter the supplied allocation.", transition: "We have practised passing on the next action; now let us consider a short recovery pause during demanding work.", presenter_safeguards: "Treat this as an educational example, not local policy or a guarantee of safety. Do not share identifiable guest details. If a real safety concern is raised, follow the organisation’s existing escalation procedure." }] }) };
    } };
  }
  }
  const mocks = {
    "@/lib/tenantRoute.server": { withTenantRoute: handler => req => handler(req, { organisationId: "synthetic-org" }) },
    "@/lib/supabaseAdmin": { supabaseAdmin: { from: table => {
      assert.equal(table, "resource_library");
      const query = { select() { return this; }, eq(field, value) { if (field === "organisation_id") queryOrg = value; return this; }, async maybeSingle() { return { data: resource, error: null }; } };
      return query;
    } } },
    "next/server": { NextResponse: { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status || 200, headers: init.headers }) } },
    openai: { __esModule: true, default: MockOpenAI },
  };
  process.env.OPENAI_API_KEY = "synthetic-test-only";
  const route = loadTs("app/api/ai/improve-presentation/route.ts", new Map(), mocks);
  const response = await route.POST(new Request("http://local.test/api/ai/improve-presentation", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ presenterGuidanceSliceOnly: true, resourceId: "synthetic-deck", slideNumbers: [4], teachingMethods: { 4: "Illustrative five-part handover sequence: Situation; Outstanding actions; Responsibility; Escalation; Confirmation. Not policy, proprietary or validated. Use a fictional hotel example and pair practice." } }),
  }));
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify({ diagnostic: body.diagnostic, assessment: body.assessment, issues: body.candidateGuidance ? guidance.assessPresenterGuidance(body.candidateGuidance.slides, "8 minutes").issues : [] }));
  assert.equal(queryOrg, "synthetic-org");
  assert.match(providerPrompt, /Situation; Outstanding actions; Responsibility; Escalation; Confirmation/);
  assert.match(providerPrompt, /Not policy, proprietary or validated/);
  assert.match(providerPrompt, /"planned_timing":\{"total":8,"teaching":2,"participation":5,"discussion":1/);
  assert.match(providerPrompt, /Original short note retained as context/);
  assert.match(body.guidance.slides[0].speaker_notes, /Situation:/);
  assert.match(body.guidance.slides[0].speaker_notes, /Outstanding actions:/);
  assert.match(body.guidance.slides[0].speaker_notes, /Responsibility:/);
  assert.match(body.guidance.slides[0].speaker_notes, /Escalation:/);
  assert.match(body.guidance.slides[0].speaker_notes, /Confirmation:/);
  assert.match(body.guidance.slides[0].speaker_notes, /Total: 8 min; Teaching: 2 min; Participation: 5 min; Discussion: 1 min/);
  assert.equal(body.readiness.noviceDeliveryReady, false);
  assert.equal(body.readiness.selectedMinutes, 8);
  assert.equal(body.readiness.workshopMinutes, 60);
  assert.equal(body.presentation, undefined);
  assert.equal(body.resource, undefined);
  assert.equal(guidance.assessTeachingScript(teachingScript, 2).complete, true);

  teachingScript = "A short, rejected placeholder script.";
  const incompleteResponse = await route.POST(new Request("http://local.test/api/ai/improve-presentation", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ presenterGuidanceSliceOnly: true, resourceId: "synthetic-deck", slideNumbers: [4], teachingMethods: { 4: "Five-part method" } }),
  }));
  const incompleteBody = await incompleteResponse.json();
  assert.equal(incompleteResponse.status, 422);
  assert.ok(incompleteBody.assessment.issueSections["Teaching script"] >= 1);
  assert.equal(incompleteBody.candidateGuidance.passedCompleteness, false);
  assert.match(incompleteBody.candidateGuidance.slides[0].speaker_notes, /A short, rejected placeholder script/);
  assert.equal(incompleteBody.resource, undefined);
});

test("guidance UI reports local API and save stages without surfacing raw exceptions", () => {
  const page = fs.readFileSync("app/dashboard/resources/page.tsx", "utf8");
  assert.match(page, /local_api_transport; HTTP unavailable/);
  assert.match(page, /operation === "openai_responses_create" \? `; provider HTTP/);
  assert.match(page, /`; stage HTTP \$\{diagnostic\.status\}`/);
  assert.match(page, /resource_save_failed; HTTP/);
  assert.match(page, /resource_save_transport/);
  assert.match(page, /Refresh the saved resource before retrying/);
});
