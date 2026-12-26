import fs from 'fs';
import path from 'path';
import { User } from '../types/user.types';

export interface PersistedAuthData {
  version: 1;
  users: Record<string, User>;
  credentials: Record<string, string>; // userId -> bcrypt password hash (never plain-text)
  tokens: Record<string, string>; // sha256(token) -> userId (never raw token)
}

const DEFAULT_STORE_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  'data',
  'auth-store.json'
);

export function getAuthStorePath(): string {
  const custom = process.env.AUTH_STORE_PATH?.trim();
  return custom ? path.resolve(custom) : DEFAULT_STORE_PATH;
}

function emptyData(): PersistedAuthData {
  return {
    version: 1,
    users: {},
    credentials: {},
    tokens: {},
  };
}

export function loadAuthStore(): PersistedAuthData {
  const storePath = getAuthStorePath();

  if (!fs.existsSync(storePath)) {
    return emptyData();
  }

  const raw = fs.readFileSync(storePath, 'utf-8').trim();
  if (!raw) {
    return emptyData();
  }

  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid auth store format in ${storePath}`);
  }

  const record = parsed as Partial<PersistedAuthData>;
  return {
    version: 1,
    users:
      record.users && typeof record.users === 'object' ? { ...record.users } : {},
    credentials:
      record.credentials && typeof record.credentials === 'object'
        ? { ...record.credentials }
        : {},
    tokens:
      record.tokens && typeof record.tokens === 'object' ? { ...record.tokens } : {},
  };
}

/**
 * Saves auth data atomically (write temp file -> rename) so a server crash
 * or restart can never leave a partially written/corrupted JSON file.
 */
export function saveAuthStore(data: PersistedAuthData): void {
  const storePath = getAuthStorePath();
  const dir = path.dirname(storePath);
  fs.mkdirSync(dir, { recursive: true });

  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, storePath);
}
