import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const source = fs.readFileSync(path.resolve("lib/presentationCanonical/providerUsage.ts"), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const compiled = { exports: {} };
new Function("require", "module", "exports", output)(require, compiled, compiled.exports);
const usage = compiled.exports;

test("canonical educational generation selects the high-quality model and estimates standard token cost", () => {
  assert.equal(usage.CANONICAL_EDUCATIONAL_MODEL, "gpt-6.2-astra");
  assert.deepEqual(usage.textProviderUsage({ input_tokens: 1000, output_tokens: 500, total_tokens: 1500 }), {
    model: "gpt-6.2-astra", inputTokens: 1000, outputTokens: 500, cachedInputTokens: 0,
    totalTokens: 1500, estimatedCostUsd: 0.028,
  });
});

test("cached text input is priced separately and rejected attempts remain measurable", () => {
  const result = usage.textProviderUsage({ input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 100, total_tokens: 1100 });
  assert.equal(result.cachedInputTokens, 400);
  assert.equal(result.estimatedCostUsd, 0.00896);
});

test("image costs are estimated only when image and text usage detail is complete", () => {
  assert.equal(usage.CANONICAL_IMAGE_MODEL, "gpt-image-2.6-sunburst");
  const result = usage.imageProviderUsage({ input_tokens: 100, input_tokens_details: { image_tokens: 20, text_tokens: 80 }, output_tokens: 200, output_tokens_details: { image_tokens: 150, text_tokens: 50 }, total_tokens: 300 }, usage.CANONICAL_IMAGE_MODEL);
  assert.equal(result.estimatedCostUsd, 0.00546);
  const incomplete = usage.imageProviderUsage({ input_tokens: 100, output_tokens: 200 }, usage.CANONICAL_IMAGE_MODEL);
  assert.equal(incomplete.estimatedCostUsd, null);
});

test("usage helper never returns prompts, content or credentials", () => {
  const result = usage.textProviderUsage({ input_tokens: 1, output_tokens: 1, api_key: "must-not-escape", prompt: "private text" });
  assert.deepEqual(Object.keys(result).sort(), ["cachedInputTokens", "estimatedCostUsd", "inputTokens", "model", "outputTokens", "totalTokens"].sort());
  assert.doesNotMatch(JSON.stringify(result), /must-not-escape|private text/);
});
