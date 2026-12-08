import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const resourcesPage = fs.readFileSync("app/dashboard/resources/page.tsx", "utf8");
const outlineRoute = fs.readFileSync("app/api/ai/presentation-outline/route.ts", "utf8");

test("presentation privacy confirmation is visible beside submission and explains the requirement", () => {
  const confirmation = resourcesPage.indexOf("Privacy confirmation required");
  const submitControls = resourcesPage.indexOf('onClick={createResource}', confirmation);

  assert.notEqual(confirmation, -1);
  assert.notEqual(submitControls, -1);
  assert.ok(submitControls - confirmation < 2_500, "confirmation should be adjacent to the submit control");
  assert.match(resourcesPage.slice(confirmation, submitControls), /only authorised aggregate organisational context/);
  assert.match(resourcesPage.slice(confirmation, submitControls), /no identifiable employee information/);
  assert.match(resourcesPage.slice(confirmation, submitControls), /role="alert"/);
});

test("missing confirmation keeps the Creator open and stops before any request starts", () => {
  const createResourceStart = resourcesPage.indexOf("async function createResource() {");
  const requestStart = resourcesPage.indexOf("setBusyAction(\"create-resource\")", createResourceStart);
  const preflight = resourcesPage.slice(createResourceStart, requestStart);

  assert.notEqual(createResourceStart, -1);
  assert.notEqual(requestStart, -1);
  assert.match(preflight, /CANONICAL_PRESENTATION_ENABLED &&\s+creatorType === "presentation" &&\s+\(!creatorAggregateContextConfirmed \|\| creatorPrivacyConfirmationSnapshot !== currentCreatorPrivacySnapshot\)/);
  assert.match(preflight, /setCreatorPrivacyConfirmationAttempted\(true\);\s*return;/);
  assert.doesNotMatch(preflight, /setCreatorOpen\(false\)|setCreator(?:Title|Goal|Notes)\(""\)/);
  assert.match(resourcesPage, /checked=\{creatorAggregateContextConfirmed && creatorPrivacyConfirmationSnapshot === currentCreatorPrivacySnapshot\}/);
});

test("changing employer or consultant context invalidates the confirmation snapshot", () => {
  const snapshotStart = resourcesPage.indexOf("const currentCreatorPrivacySnapshot = JSON.stringify([");
  const snapshotEnd = resourcesPage.indexOf("]);", snapshotStart);
  const snapshot = resourcesPage.slice(snapshotStart, snapshotEnd);

  assert.notEqual(snapshotStart, -1);
  assert.notEqual(snapshotEnd, -1);
  for (const field of [
    "creatorEmployerName",
    "creatorEmployerContext",
    "creatorConsultantContext",
    "creatorConsultantRationale",
    "creatorConsultantShareApproved",
    "creatorDeliveryArrangements",
    "creatorAudienceKnowledgeLevel",
  ]) {
    assert.match(snapshot, new RegExp(`\\b${field}\\b`));
  }
  assert.match(resourcesPage, /Editing any brief or sharing detail after confirmation requires you to confirm again/);
});

test("the confirmation remains part of the request and is still enforced server-side", () => {
  assert.match(resourcesPage, /body\.aggregateContextConfirmed = creatorAggregateContextConfirmed;/);
  assert.match(outlineRoute, /body\?\.aggregateContextConfirmed !== true/);
});

test("plan-stage diagnostics and retry guidance stay visible without clearing the entered brief", () => {
  assert.match(resourcesPage, /stageBody\.canonicalStage === "plan" \|\| stageBody\.canonicalStage === "units"/);
  assert.match(resourcesPage, /formatProviderFailureDiagnostic\(result\?\.failure\)/);
  assert.match(resourcesPage, /Your brief remains in this form/);
  assert.match(resourcesPage, /Retry generation/);
  assert.match(resourcesPage, /canonicalDraftKey === generationKey \? canonicalPlanDraft/);
  assert.match(resourcesPage, /employerName: creatorEmployerName, employerContext: creatorEmployerContext/);
  const createStart = resourcesPage.indexOf("async function createResource() {");
  const createEnd = resourcesPage.indexOf("function startEditingSelected()", createStart);
  const createFlow = resourcesPage.slice(createStart, createEnd);
  const catchBlock = createFlow.slice(createFlow.indexOf("} catch (e: any) {"));
  assert.doesNotMatch(catchBlock, /setCreatorOpen\(false\)|setCreator(?:Title|Goal|Notes)\(""\)/);
  assert.match(createFlow, /await loadResources\(\);[\s\S]*setCreatorOpen\(false\)/, "the Creator closes only after the resource is saved");
});
