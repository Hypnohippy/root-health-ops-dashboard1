import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const moduleExports = { exports: {} };
const helperSource = fs.readFileSync("lib/providerFailureDiagnostics.ts", "utf8");
const javascript = ts.transpileModule(helperSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInNewContext(javascript, { module: moduleExports, exports: moduleExports.exports });
const { formatProviderFailureDiagnostic } = moduleExports.exports;

test("formats safe plan and units-provider category, status, class, transport code, and correlation ID", () => {
  assert.equal(
    formatProviderFailureDiagnostic({
      operation: "plan",
      category: "provider_rate_limit_or_quota",
      status: 429,
      errorClass: "RateLimitError",
      transportCode: "ETIMEDOUT",
      requestId: "d9428888-122b-4f55-8db7-dabf1cce21a3",
      message: "raw provider message must not be exposed",
    }),
    "Provider diagnostic: category=provider_rate_limit_or_quota; status=429; errorClass=RateLimitError; transportCode=ETIMEDOUT; requestId=d9428888-122b-4f55-8db7-dabf1cce21a3",
  );
  assert.match(formatProviderFailureDiagnostic({ operation: "units", category: "provider_error", status: null, errorClass: "APIError" }) || "", /category=provider_error; status=unavailable; errorClass=APIError/);
});

test("does not expose unapproved values, provider bodies, invalid correlation IDs, or other stages", () => {
  const diagnostic = formatProviderFailureDiagnostic({
    operation: "units",
    category: "raw secret or payload",
    status: 200,
    errorClass: "CustomError with private detail",
    transportCode: "PRIVATE_TOKEN",
    requestId: "secret-not-a-uuid",
    body: { prompt: "private request content" },
  });
  assert.equal(diagnostic, "Provider diagnostic: category=provider_error; status=unavailable; errorClass=OtherError");
  assert.doesNotMatch(diagnostic || "", /secret|PRIVATE_TOKEN|private request content/i);
  assert.equal(formatProviderFailureDiagnostic({ operation: "assemble", category: "provider_error" }), null);
  assert.equal(formatProviderFailureDiagnostic("provider error"), null);
  assert.equal(formatProviderFailureDiagnostic(null), null);
});
