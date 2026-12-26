import { GenieTokenUsage } from '../types/genie.types';

export interface ModelPricingConfig {
  model: string;
  currency: 'USD';
  inputCostPer1MTokens: number | null;
  outputCostPer1MTokens: number | null;
  configured: boolean;
  source: string;
}

function readOptionalNonNegative(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Loads model pricing strictly from environment variables so estimated API costs
 * are never fabricated from hardcoded/stale assumptions.
 */
export function getModelPricing(model: string): ModelPricingConfig {
  const inputCost = readOptionalNonNegative(process.env.GEMINI_INPUT_COST_PER_1M);
  const outputCost = readOptionalNonNegative(process.env.GEMINI_OUTPUT_COST_PER_1M);
  const configured = inputCost !== null && outputCost !== null;

  return {
    model,
    currency: 'USD',
    inputCostPer1MTokens: inputCost,
    outputCostPer1MTokens: outputCost,
    configured,
    source: configured
      ? 'environment (GEMINI_INPUT_COST_PER_1M / GEMINI_OUTPUT_COST_PER_1M)'
      : 'not configured',
  };
}

export function estimateTokenCost(
  usage: GenieTokenUsage | undefined,
  pricing: ModelPricingConfig
): number | null {
  if (
    !usage ||
    !pricing.configured ||
    pricing.inputCostPer1MTokens === null ||
    pricing.outputCostPer1MTokens === null
  ) {
    return null;
  }

  const inputUsd = (usage.promptTokens / 1_000_000) * pricing.inputCostPer1MTokens;
  const outputUsd = (usage.completionTokens / 1_000_000) * pricing.outputCostPer1MTokens;
  return Math.round((inputUsd + outputUsd) * 1_000_000) / 1_000_000;
}
