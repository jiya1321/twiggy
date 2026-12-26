import dotenv from 'dotenv';

// Load variables from a local .env file into process.env
dotenv.config();

function readPositiveNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readNonNegativeNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

// If ORDER_STEP_MS is explicitly set, use it as the default delay for every stage.
// Otherwise use realistic multi-minute defaults in production and fast demo defaults in dev/test.
const explicitOrderStepMs =
  process.env.ORDER_STEP_MS !== undefined && process.env.ORDER_STEP_MS.trim() !== ''
    ? readPositiveNumber(process.env.ORDER_STEP_MS, 15 * 1000)
    : undefined;

const orderStepMs = explicitOrderStepMs ?? (isProduction ? 5 * 60 * 1000 : 15 * 1000);

const orderStageDelaysMs = {
  ACCEPTED: readPositiveNumber(
    process.env.ORDER_DELAY_ACCEPTED_MS ?? process.env.ORDER_DELAY_CONFIRMED_MS,
    explicitOrderStepMs ?? (isProduction ? 2 * 60 * 1000 : 10 * 1000)
  ),
  PREPARING: readPositiveNumber(
    process.env.ORDER_DELAY_PREPARING_MS,
    explicitOrderStepMs ?? (isProduction ? 3 * 60 * 1000 : 12 * 1000)
  ),
  OUT_FOR_DELIVERY: readPositiveNumber(
    process.env.ORDER_DELAY_OUT_FOR_DELIVERY_MS,
    explicitOrderStepMs ?? (isProduction ? 12 * 60 * 1000 : 15 * 1000)
  ),
  DELIVERED: readPositiveNumber(
    process.env.ORDER_DELAY_DELIVERED_MS,
    explicitOrderStepMs ?? (isProduction ? 15 * 60 * 1000 : 15 * 1000)
  ),
};

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv,
  corsOrigin: process.env.CORS_ORIGIN || '*',

  // Configurable commerce settings
  defaultTravelMinutes: readPositiveNumber(process.env.DEFAULT_TRAVEL_MINUTES, 15),
  deliveryFee: readNonNegativeNumber(process.env.DELIVERY_FEE, 30),
  taxRate: readNonNegativeNumber(process.env.TAX_RATE, 0.05),
  previewTtlMs: readPositiveNumber(process.env.PREVIEW_TTL_MS, 5 * 60 * 1000),
  orderStepMs,
  orderStageDelaysMs,

  // Gemini AI configuration (M4)
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  mcpServerUrl:
    process.env.MCP_SERVER_URL?.trim() ||
    `http://127.0.0.1:${Number(process.env.PORT) || 5000}/mcp`,
  highValueConfirmThreshold: readPositiveNumber(
    process.env.HIGH_VALUE_CONFIRM_THRESHOLD,
    2000
  ),
};
