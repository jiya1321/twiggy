import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import {
  AuthTokenResponse,
  DIET_OPTIONS,
  Diet,
  User,
  UserProfile,
} from '../types/user.types';
import { CommerceError } from '../utils/errors';
import {
  PersistedAuthData,
  loadAuthStore,
  saveAuthStore,
} from './authStore';

const BCRYPT_SALT_ROUNDS = 10;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DEFAULT_SIGNUP_PROFILE: UserProfile = {
  diet: 'veg',
  allergens: [],
  city: 'Bengaluru',
  budget: 500,
};

// Persistent maps hydrated from data/auth-store.json on startup.
// Users are keyed by user.id so carts and orders stay cleanly isolated per user.
const usersById = new Map<string, User>();
const userIdByEmail = new Map<string, string>();
// Password hashes kept strictly separate from User so they can never leak in API responses.
const passwordHashByUserId = new Map<string, string>();
// Map SHA-256 hash of each bearer token -> user.id (avoids storing raw tokens on disk/memory).
const userIdByTokenHash = new Map<string, string>();

// Ephemeral user IDs created by POST /api/eval/token stay in memory so eval runs never bloat disk storage.
const ephemeralUserIds = new Set<string>();

function hydrateFromDisk(): void {
  usersById.clear();
  userIdByEmail.clear();
  passwordHashByUserId.clear();
  userIdByTokenHash.clear();
  ephemeralUserIds.clear();

  const stored = loadAuthStore();
  for (const [id, user] of Object.entries(stored.users)) {
    if (!user || typeof user !== 'object') continue;
    usersById.set(id, {
      ...user,
      allergens: Array.isArray(user.allergens) ? [...user.allergens] : [],
    });
    if (typeof user.email === 'string' && user.email.trim()) {
      userIdByEmail.set(user.email.trim().toLowerCase(), id);
    }
  }
  for (const [id, hash] of Object.entries(stored.credentials)) {
    if (typeof hash === 'string' && hash.length > 0) {
      passwordHashByUserId.set(id, hash);
    }
  }
  for (const [tokenHash, id] of Object.entries(stored.tokens)) {
    if (typeof id === 'string' && usersById.has(id)) {
      userIdByTokenHash.set(tokenHash, id);
    }
  }
}

function persistToDisk(): void {
  const users: Record<string, User> = {};
  const credentials: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  for (const [id, user] of usersById.entries()) {
    if (ephemeralUserIds.has(id)) continue;
    users[id] = cloneUser(user);
  }
  for (const [id, hash] of passwordHashByUserId.entries()) {
    if (ephemeralUserIds.has(id)) continue;
    credentials[id] = hash;
  }
  for (const [tokenHash, id] of userIdByTokenHash.entries()) {
    if (ephemeralUserIds.has(id)) continue;
    tokens[tokenHash] = id;
  }

  const payload: PersistedAuthData = {
    version: 1,
    users,
    credentials,
    tokens,
  };
  saveAuthStore(payload);
}

// Hydrate persistent accounts immediately on module load.
hydrateFromDisk();

/**
 * Re-reads accounts, password hashes, and active tokens from disk.
 * Primarily used by persistence tests to simulate a backend restart.
 */
export function reloadAuthStoreFromDisk(): void {
  hydrateFromDisk();
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function cloneUser(user: User): User {
  return {
    ...user,
    allergens: [...user.allergens],
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidDiet(value: unknown): value is Diet {
  return typeof value === 'string' && (DIET_OPTIONS as readonly string[]).includes(value);
}

export type ProfileValidationResult =
  | { valid: true; profile: UserProfile }
  | { valid: false; errors: string[] };

export function validateUserProfile(input: unknown): ProfileValidationResult {
  if (!isPlainObject(input)) {
    return {
      valid: false,
      errors: ['"profile" must be a JSON object.'],
    };
  }

  const errors: string[] = [];

  // Validate diet
  if (!isValidDiet(input.diet)) {
    errors.push(
      `"diet" must be one of: ${DIET_OPTIONS.join(', ')}.`
    );
  }

  // Validate allergens
  let normalizedAllergens: string[] = [];
  if (!Array.isArray(input.allergens)) {
    errors.push('"allergens" must be an array of strings.');
  } else {
    const seen = new Set<string>();
    for (let i = 0; i < input.allergens.length; i++) {
      const item = input.allergens[i];
      if (typeof item !== 'string' || item.trim().length === 0) {
        errors.push(`"allergens[${i}]" must be a non-empty string.`);
      } else {
        const trimmed = item.trim();
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          normalizedAllergens.push(trimmed);
        }
      }
    }
  }

  // Validate city
  let normalizedCity = '';
  if (typeof input.city !== 'string' || input.city.trim().length === 0) {
    errors.push('"city" must be a non-empty string.');
  } else {
    normalizedCity = input.city.trim();
  }

  // Validate budget
  if (
    typeof input.budget !== 'number' ||
    !Number.isFinite(input.budget) ||
    input.budget <= 0
  ) {
    errors.push('"budget" must be a positive number.');
  }

  // Validate optional delivery address (keeps POST /api/eval/token fully backward-compatible)
  let normalizedAddress: string | undefined;
  if (input.address !== undefined && input.address !== null) {
    if (typeof input.address !== 'string') {
      errors.push('"address" must be a string when provided.');
    } else {
      const trimmed = input.address.trim();
      if (trimmed.length > 240) {
        errors.push('"address" must be 240 characters or fewer.');
      } else if (trimmed.length > 0) {
        normalizedAddress = trimmed;
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    profile: {
      diet: input.diet as Diet,
      allergens: normalizedAllergens,
      city: normalizedCity,
      budget: input.budget as number,
      ...(normalizedAddress !== undefined ? { address: normalizedAddress } : {}),
    },
  };
}

function generateUniqueUserId(): string {
  let id = crypto.randomUUID();
  while (usersById.has(id)) {
    id = crypto.randomUUID();
  }
  return id;
}

function issueTokenForUser(user: User, persist = true): AuthTokenResponse {
  // 32 random bytes = 256 bits of cryptographic entropy (64 hex chars)
  let token = crypto.randomBytes(32).toString('hex');
  let tokenHash = hashToken(token);
  while (userIdByTokenHash.has(tokenHash)) {
    token = crypto.randomBytes(32).toString('hex');
    tokenHash = hashToken(token);
  }

  userIdByTokenHash.set(tokenHash, user.id);
  if (persist && !ephemeralUserIds.has(user.id)) {
    persistToDisk();
  }

  return {
    token,
    tokenType: 'Bearer',
    user: cloneUser(user),
  };
}

export function createEvalSession(profile: UserProfile): AuthTokenResponse {
  const user: User = {
    id: generateUniqueUserId(),
    diet: profile.diet,
    allergens: [...profile.allergens],
    city: profile.city,
    budget: profile.budget,
    ...(profile.address ? { address: profile.address } : {}),
    profileCompleted: true,
    createdAt: new Date().toISOString(),
  };

  ephemeralUserIds.add(user.id);
  usersById.set(user.id, user);
  return issueTokenForUser(user, false);
}

export async function registerUser(input: {
  name: unknown;
  email: unknown;
  password: unknown;
  profile?: unknown;
}): Promise<AuthTokenResponse> {
  const errors: string[] = [];

  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (cleanName.length < 2 || cleanName.length > 80) {
    errors.push('"name" must be between 2 and 80 characters.');
  }

  const cleanEmail =
    typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_PATTERN.test(cleanEmail)) {
    errors.push('"email" must be a valid email address.');
  }

  const rawPassword = typeof input.password === 'string' ? input.password : '';
  if (rawPassword.length < 8 || rawPassword.length > 128) {
    errors.push('"password" must be between 8 and 128 characters.');
  }

  let profile: UserProfile = {
    ...DEFAULT_SIGNUP_PROFILE,
    allergens: [...DEFAULT_SIGNUP_PROFILE.allergens],
  };
  if (input.profile !== undefined) {
    const validated = validateUserProfile(input.profile);
    if (!validated.valid) {
      errors.push(...validated.errors);
    } else {
      profile = validated.profile;
    }
  }

  if (errors.length > 0) {
    throw new CommerceError(400, 'Invalid signup data', errors.join(' '));
  }

  if (userIdByEmail.has(cleanEmail)) {
    throw new CommerceError(
      409,
      'Email already registered',
      'An account with this email already exists. Please log in instead.'
    );
  }

  const passwordHash = await bcrypt.hash(rawPassword, BCRYPT_SALT_ROUNDS);
  const user: User = {
    id: generateUniqueUserId(),
    name: cleanName,
    email: cleanEmail,
    diet: profile.diet,
    allergens: [...profile.allergens],
    city: profile.city,
    budget: profile.budget,
    ...(profile.address ? { address: profile.address } : {}),
    profileCompleted: input.profile !== undefined,
    createdAt: new Date().toISOString(),
  };

  usersById.set(user.id, user);
  userIdByEmail.set(cleanEmail, user.id);
  passwordHashByUserId.set(user.id, passwordHash);

  return issueTokenForUser(user);
}

export async function loginUser(
  email: unknown,
  password: unknown
): Promise<AuthTokenResponse> {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!cleanEmail || !rawPassword) {
    throw new CommerceError(
      400,
      'Missing credentials',
      'Both "email" and "password" are required.'
    );
  }

  const userId = userIdByEmail.get(cleanEmail);
  const passwordHash = userId ? passwordHashByUserId.get(userId) : undefined;
  const user = userId ? usersById.get(userId) : undefined;

  if (!user || !passwordHash) {
    throw new CommerceError(401, 'Invalid credentials', 'Invalid email or password.');
  }

  const matches = await bcrypt.compare(rawPassword, passwordHash);
  if (!matches) {
    throw new CommerceError(401, 'Invalid credentials', 'Invalid email or password.');
  }

  return issueTokenForUser(user);
}

export function revokeToken(token: string): boolean {
  const tokenHash = hashToken(token);
  const ownerId = userIdByTokenHash.get(tokenHash);
  const deleted = userIdByTokenHash.delete(tokenHash);
  if (deleted && ownerId && !ephemeralUserIds.has(ownerId)) {
    persistToDisk();
  }
  return deleted;
}

export function updateUserProfile(
  userId: string,
  profile: UserProfile,
  name?: string
): User {
  const existing = usersById.get(userId);
  if (!existing) {
    throw new CommerceError(404, 'User not found', 'Authenticated user not found.');
  }

  if (name !== undefined) {
    const cleanName = name.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new CommerceError(
        400,
        'Invalid name',
        '"name" must be between 2 and 80 characters.'
      );
    }
    existing.name = cleanName;
  }

  existing.diet = profile.diet;
  existing.allergens = [...profile.allergens];
  existing.city = profile.city;
  existing.budget = profile.budget;
  if (profile.address !== undefined) {
    existing.address = profile.address;
  } else {
    delete existing.address;
  }
  existing.profileCompleted = true;

  if (!ephemeralUserIds.has(userId)) {
    persistToDisk();
  }

  return cloneUser(existing);
}

export function getUserByToken(token: string): User | undefined {
  const userId = userIdByTokenHash.get(hashToken(token));
  if (!userId) {
    return undefined;
  }

  const user = usersById.get(userId);
  return user ? cloneUser(user) : undefined;
}

export function getUserById(userId: string): User | undefined {
  const user = usersById.get(userId);
  return user ? cloneUser(user) : undefined;
}
