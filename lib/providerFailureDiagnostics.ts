const SAFE_PROVIDER_CATEGORIES = new Set([
  "provider_error",
  "tls_validation_failure",
  "network_or_timeout",
  "provider_authentication",
  "provider_rate_limit_or_quota",
  "provider_timeout",
  "provider_unavailable",
  "provider_rejected_request",
  "client_or_transport_error",
]);

const SAFE_PROVIDER_ERROR_CLASSES = new Set([
  "APIConnectionError",
  "APIConnectionTimeoutError",
  "APIError",
  "AuthenticationError",
  "RateLimitError",
  "BadRequestError",
  "InternalServerError",
  "PermissionDeniedError",
  "NotFoundError",
  "UnprocessableEntityError",
  "OpenAIError",
  "TypeError",
  "OtherError",
]);

const SAFE_PROVIDER_TRANSPORT_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
]);

/** Formats only allowlisted plan/units diagnostics; raw provider data is never surfaced. */
export function formatProviderFailureDiagnostic(failure: unknown): string | null {
  if (!failure || typeof failure !== "object" || Array.isArray(failure)) return null;

  const value = failure as Record<string, unknown>;
  if (value.operation !== "plan" && value.operation !== "units") return null;

  const rawCategory = String(value.category ?? "");
  const category = SAFE_PROVIDER_CATEGORIES.has(rawCategory) ? rawCategory : "provider_error";
  const status = Number.isInteger(value.status) && Number(value.status) >= 400 && Number(value.status) <= 599
    ? String(value.status)
    : "unavailable";
  const rawErrorClass = String(value.errorClass ?? "");
  const errorClass = SAFE_PROVIDER_ERROR_CLASSES.has(rawErrorClass) ? rawErrorClass : "OtherError";
  const rawTransportCode = String(value.transportCode ?? "").toUpperCase();
  const transportCode = SAFE_PROVIDER_TRANSPORT_CODES.has(rawTransportCode) ? rawTransportCode : "";

  const requestId = typeof value.requestId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.requestId)
    ? value.requestId
    : "";
  return "Provider diagnostic: category=" + category + "; status=" + status + "; errorClass=" + errorClass + (transportCode ? "; transportCode=" + transportCode : "") + (requestId ? "; requestId=" + requestId : "");
}
