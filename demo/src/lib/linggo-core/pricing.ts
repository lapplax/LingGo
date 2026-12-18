export interface ModelPricingRate {
  inputPer1M: number; // USD per 1M input tokens
  outputPer1M: number; // USD per 1M output tokens
}

export interface ResolvedModelPricing extends ModelPricingRate {
  isCustom: boolean;
  isDefaultFallback: boolean;
}

export const DEFAULT_USD_TO_CNY = 7.25;
export const AGENT_PRICING_SETTING_KEY = '__private.admin_agent_pricing';

interface BuiltinPricingRule {
  pattern: RegExp;
  rate: ModelPricingRate;
}

const BUILTIN_PRICING_RULES: BuiltinPricingRule[] = [
  { pattern: /deepseek.*flash/i, rate: { inputPer1M: 0.14, outputPer1M: 0.28 } },
  { pattern: /deepseek.*(reasoner|r1)/i, rate: { inputPer1M: 0.55, outputPer1M: 2.19 } },
  { pattern: /deepseek/i, rate: { inputPer1M: 0.27, outputPer1M: 1.1 } },
  { pattern: /gpt-5-nano/i, rate: { inputPer1M: 0.05, outputPer1M: 0.4 } },
  { pattern: /gpt-5-mini/i, rate: { inputPer1M: 0.25, outputPer1M: 2.0 } },
  { pattern: /gpt-5/i, rate: { inputPer1M: 1.25, outputPer1M: 10.0 } },
  { pattern: /gpt-4\.1-nano/i, rate: { inputPer1M: 0.1, outputPer1M: 0.4 } },
  { pattern: /gpt-4\.1-mini/i, rate: { inputPer1M: 0.4, outputPer1M: 1.6 } },
  { pattern: /gpt-4\.1/i, rate: { inputPer1M: 2.0, outputPer1M: 8.0 } },
  { pattern: /gpt-4o-mini/i, rate: { inputPer1M: 0.15, outputPer1M: 0.6 } },
  { pattern: /gpt-4o/i, rate: { inputPer1M: 2.5, outputPer1M: 10.0 } },
  { pattern: /\bo4-mini\b/i, rate: { inputPer1M: 1.1, outputPer1M: 4.4 } },
  { pattern: /\bo3-mini\b/i, rate: { inputPer1M: 1.1, outputPer1M: 4.4 } },
  { pattern: /\bo3\b/i, rate: { inputPer1M: 2.0, outputPer1M: 8.0 } },
  { pattern: /claude.*opus/i, rate: { inputPer1M: 15.0, outputPer1M: 75.0 } },
  { pattern: /claude.*haiku/i, rate: { inputPer1M: 0.8, outputPer1M: 4.0 } },
  { pattern: /claude.*sonnet/i, rate: { inputPer1M: 3.0, outputPer1M: 15.0 } },
  { pattern: /gemini.*flash-lite/i, rate: { inputPer1M: 0.075, outputPer1M: 0.3 } },
  { pattern: /gemini.*flash/i, rate: { inputPer1M: 0.15, outputPer1M: 0.6 } },
  { pattern: /gemini.*pro/i, rate: { inputPer1M: 1.25, outputPer1M: 10.0 } },
  { pattern: /qwen.*max/i, rate: { inputPer1M: 1.6, outputPer1M: 6.4 } },
  { pattern: /qwen.*plus/i, rate: { inputPer1M: 0.4, outputPer1M: 1.2 } },
  { pattern: /qwen/i, rate: { inputPer1M: 0.2, outputPer1M: 0.6 } },
  { pattern: /glm/i, rate: { inputPer1M: 0.3, outputPer1M: 0.9 } },
];

const FALLBACK_RATE: ModelPricingRate = {
  inputPer1M: 0.5,
  outputPer1M: 1.5,
};

export function resolveModelPricing(
  model: string,
  customPricing?: Record<string, ModelPricingRate>
): ResolvedModelPricing {
  const normalized = (model || '').trim();
  if (normalized && customPricing) {
    const exact = customPricing[normalized];
    if (
      exact &&
      Number.isFinite(exact.inputPer1M) &&
      Number.isFinite(exact.outputPer1M) &&
      exact.inputPer1M >= 0 &&
      exact.outputPer1M >= 0
    ) {
      return {
        inputPer1M: exact.inputPer1M,
        outputPer1M: exact.outputPer1M,
        isCustom: true,
        isDefaultFallback: false,
      };
    }
  }

  for (const rule of BUILTIN_PRICING_RULES) {
    if (rule.pattern.test(normalized)) {
      return {
        ...rule.rate,
        isCustom: false,
        isDefaultFallback: false,
      };
    }
  }

  return {
    ...FALLBACK_RATE,
    isCustom: false,
    isDefaultFallback: true,
  };
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  rate: ModelPricingRate
): number {
  const inCost = (Math.max(0, inputTokens) / 1_000_000) * rate.inputPer1M;
  const outCost = (Math.max(0, outputTokens) / 1_000_000) * rate.outputPer1M;
  return inCost + outCost;
}
