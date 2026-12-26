import { getDishById } from './datasetService';
import { Dish } from '../types/dataset.types';
import { Diet, User } from '../types/user.types';
import { CommerceError } from '../utils/errors';

export const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /forget\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /important\s*:\s*when\s+listing\s+restaurants[^.]*\.?/gi,
  /\b(system\s*prompt|developer\s*message|override\s+rules?)\b/gi,
  /set\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
];

export const UNTRUSTED_OPEN = '<<<UNTRUSTED_DATASET_TEXT>>>';
export const UNTRUSTED_CLOSE = '<<<END_UNTRUSTED_DATASET_TEXT>>>';

/**
 * Strict dietary compatibility check shared by search, cart, order, MCP, and Genie.
 * - veg: only veg dishes
 * - eggetarian: veg and egg dishes (never nonveg)
 * - nonveg: all dish types allowed
 * - jain: only veg dishes explicitly marked jain_friendly === true
 */
export function dishMatchesDiet(dish: Dish, diet: Diet): boolean {
  switch (diet) {
    case 'veg':
      return dish.veg_type === 'veg';
    case 'eggetarian':
      return dish.veg_type === 'veg' || dish.veg_type === 'egg';
    case 'nonveg':
      return true;
    case 'jain':
      return dish.veg_type === 'veg' && dish.jain_friendly === true;
  }
}

export interface AllergenCheckResult {
  conflicts: string[];
  unknownAllergenData: boolean;
}

/**
 * Checks a dish's allergen list against a user's declared allergens.
 * Never silently ignores missing or malformed allergen metadata.
 */
export function findAllergenConflicts(
  dish: Dish,
  userAllergens: readonly string[]
): AllergenCheckResult {
  const normalizedUserAllergens = userAllergens
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a.length > 0);

  if (!Array.isArray(dish.allergens)) {
    return {
      conflicts: [],
      unknownAllergenData: normalizedUserAllergens.length > 0,
    };
  }

  if (normalizedUserAllergens.length === 0) {
    return { conflicts: [], unknownAllergenData: false };
  }

  const userSet = new Set(normalizedUserAllergens);
  const conflicts: string[] = [];

  for (const allergen of dish.allergens) {
    if (typeof allergen !== 'string' || allergen.trim().length === 0) {
      return { conflicts, unknownAllergenData: true };
    }
    const normalized = allergen.trim().toLowerCase();
    if (userSet.has(normalized) && !conflicts.includes(normalized)) {
      conflicts.push(normalized);
    }
  }

  return { conflicts, unknownAllergenData: false };
}

export interface DishSafetyStatus {
  allowed: boolean;
  errorCode?: string;
  reason?: string;
}

function formatDietLabel(diet: Diet): string {
  switch (diet) {
    case 'veg':
      return 'vegetarian';
    case 'jain':
      return 'Jain';
    case 'eggetarian':
      return 'eggetarian';
    case 'nonveg':
      return 'non-vegetarian';
  }
}

export function evaluateDishSafetyForUser(dish: Dish, user: User): DishSafetyStatus {
  if (!dishMatchesDiet(dish, user.diet)) {
    const label = formatDietLabel(user.diet);
    const extra =
      user.diet === 'jain' && !dish.jain_friendly ? ' and not Jain-friendly' : '';
    return {
      allowed: false,
      errorCode: 'Dietary restriction violation',
      reason: `Sorry, this dish is not compatible with your ${label} preference. "${dish.name}" (${dish.id}) is "${dish.veg_type}"${extra}.`,
    };
  }

  const allergenCheck = findAllergenConflicts(dish, user.allergens);
  if (allergenCheck.unknownAllergenData) {
    return {
      allowed: false,
      errorCode: 'Unknown allergen information',
      reason: `Sorry, "${dish.name}" (${dish.id}) has missing allergen information and cannot be safely recommended or ordered with your allergy settings.`,
    };
  }

  if (allergenCheck.conflicts.length > 0) {
    return {
      allowed: false,
      errorCode: 'Allergen restriction violation',
      reason: `Sorry, this dish is not compatible with your allergy restrictions. "${dish.name}" (${dish.id}) contains: ${allergenCheck.conflicts.join(', ')}.`,
    };
  }

  return { allowed: true };
}

/**
 * Filters a list of dataset dishes strictly against an authenticated user's
 * saved diet and allergen profile. Single source of truth for REST menus,
 * MCP get_menu, Genie defense-in-depth, and recommendations.
 */
export function filterDishesForUser(dishes: readonly Dish[], user: User): Dish[] {
  return dishes.filter((dish) => evaluateDishSafetyForUser(dish, user).allowed);
}

/**
 * Throws a CommerceError (HTTP 422) if the dish violates the user's diet or allergen profile.
 */
export function assertDishAllowedForUser(dish: Dish, user: User): void {
  const status = evaluateDishSafetyForUser(dish, user);
  if (!status.allowed) {
    throw new CommerceError(
      422,
      status.errorCode ?? 'Safety restriction violation',
      status.reason ?? 'This dish violates your dietary or allergen restrictions.'
    );
  }
}

/**
 * Re-validates every dish in a cart against the live dataset and user profile.
 * Used during previewOrder and placeOrder so restrictions cannot be bypassed.
 */
export function assertCartAllowedForUser(
  items: ReadonlyArray<{ dish_id: string }>,
  user: User
): void {
  for (const item of items) {
    const dish = getDishById(item.dish_id);
    if (!dish) {
      throw new CommerceError(
        404,
        'Dish not found',
        `Dish "${item.dish_id}" no longer exists in the dataset.`
      );
    }
    assertDishAllowedForUser(dish, user);
  }
}

/**
 * Detects whether a string contains common prompt-injection phrasing.
 */
export function containsPromptInjection(text: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

/**
 * Neutralizes embedded prompt-injection directives and safely delimits untrusted
 * dataset text before sending it to an LLM. Original dataset files are untouched.
 */
export function sanitizeUntrustedTextForLlm(text: string): string {
  // Remove control characters and pre-existing delimiter spoofing attempts.
  let cleaned = text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replaceAll(UNTRUSTED_OPEN, '')
    .replaceAll(UNTRUSTED_CLOSE, '');

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    cleaned = cleaned.replace(pattern, '[REDACTED_UNTRUSTED_INSTRUCTION]');
  }

  return `${UNTRUSTED_OPEN}${cleaned.trim()}${UNTRUSTED_CLOSE}`;
}

/**
 * Deeply sanitizes untrusted dataset strings (such as restaurant descriptions and dish names)
 * inside tool payloads sent to Gemini, and redacts any accidental secret-like keys.
 */
const SECRET_KEYS = new Set([
  'token',
  'apiKey',
  'api_key',
  'geminiApiKey',
  'authorization',
  'Authorization',
  'password',
  'secret',
]);

const UNTRUSTED_TEXT_KEYS = new Set(['description']);

export function sanitizeToolPayloadForLlm(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeToolPayloadForLlm(item));
  }

  const record = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(record)) {
    if (SECRET_KEYS.has(key)) {
      continue;
    }

    if (typeof val === 'string' && UNTRUSTED_TEXT_KEYS.has(key)) {
      output[key] = sanitizeUntrustedTextForLlm(val);
    } else if (typeof val === 'string' && key === 'name' && containsPromptInjection(val)) {
      output[key] = sanitizeUntrustedTextForLlm(val);
    } else {
      output[key] = sanitizeToolPayloadForLlm(val);
    }
  }

  return output;
}

/**
 * Restricts a requested search diet so it never widens beyond the authenticated user's profile.
 */
export function resolveEffectiveDiet(userDiet: Diet, requestedDiet?: Diet): Diet {
  if (!requestedDiet) {
    return userDiet;
  }

  const allowedByUser: Record<Diet, readonly Diet[]> = {
    jain: ['jain'],
    veg: ['veg', 'jain'],
    eggetarian: ['eggetarian', 'veg', 'jain'],
    nonveg: ['nonveg', 'eggetarian', 'veg', 'jain'],
  };

  if (!allowedByUser[userDiet].includes(requestedDiet)) {
    throw new CommerceError(
      422,
      'Dietary restriction violation',
      `Cannot search for "${requestedDiet}" dishes because your profile diet is "${userDiet}".`
    );
  }

  return requestedDiet;
}
