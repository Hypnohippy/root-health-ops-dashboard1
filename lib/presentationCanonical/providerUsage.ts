export const CANONICAL_EDUCATIONAL_MODEL = "gpt-6.2-astra" as const;
export const CANONICAL_IMAGE_MODEL = "gpt-image-2.6-sunburst" as const;

const finite = (value: unknown) => Number.isFinite(Number(value)) && Number(value) >= 0 ? Math.floor(Number(value)) : 0;
const usd = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

/** Usage and cost estimates use current Standard list rates and remain separate from commercial charges. */
export function textProviderUsage(usage: any) {
  if (!usage) return null;
  const inputTokens = finite(usage.input_tokens);
  const outputTokens = finite(usage.output_tokens);
  const cachedInputTokens = Math.min(inputTokens, finite(usage.input_tokens_details?.cached_tokens));
  const uncachedInputTokens = inputTokens - cachedInputTokens;
  const estimatedCostUsd = usd((uncachedInputTokens * 8 + cachedInputTokens * 0.4 + outputTokens * 40) / 1_000_000);
  return { model: CANONICAL_EDUCATIONAL_MODEL, inputTokens, outputTokens, cachedInputTokens, totalTokens: finite(usage.total_tokens) || inputTokens + outputTokens, estimatedCostUsd };
}

/** Image models report image/text token detail separately; return null cost if usage detail is incomplete. */
export function imageProviderUsage(usage: any, model: string) {
  if (!usage) return null;
  const inputTokens = finite(usage.input_tokens);
  const outputTokens = finite(usage.output_tokens);
  const inputDetails = usage.input_tokens_details || {};
  const outputDetails = usage.output_tokens_details || {};
  const inputImageTokens = finite(inputDetails.image_tokens);
  const inputTextTokens = finite(inputDetails.text_tokens);
  const outputImageTokens = finite(outputDetails.image_tokens);
  const outputTextTokens = finite(outputDetails.text_tokens);
  const detailComplete = inputImageTokens + inputTextTokens >= inputTokens && outputImageTokens + outputTextTokens >= outputTokens;
  const estimatedCostUsd = detailComplete
    ? usd((inputImageTokens * 8 + inputTextTokens * 5 + outputImageTokens * 30 + outputTextTokens * 8) / 1_000_000)
    : null;
  return { model, inputTokens, outputTokens, totalTokens: finite(usage.total_tokens) || inputTokens + outputTokens, inputImageTokens, inputTextTokens, outputImageTokens, outputTextTokens, estimatedCostUsd };
}
