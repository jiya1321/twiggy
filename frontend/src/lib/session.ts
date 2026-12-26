import type { ConversationRecord, User } from '../types/api';

const TOKEN_KEY = 'twiggy_genie_token';
const USER_KEY = 'twiggy_genie_user';
const ORDER_IDS_KEY = 'twiggy_genie_order_ids';
const CONVERSATIONS_KEY = 'twiggy_genie_conversations';

export function loadStoredSession(): { token: string | null; user: User | null } {
  try {
    const token = sessionStorage.getItem(TOKEN_KEY);
    const rawUser = sessionStorage.getItem(USER_KEY);
    const user = rawUser ? (JSON.parse(rawUser) as User) : null;
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

export function saveStoredSession(token: string, user: User): void {
  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearStoredSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(ORDER_IDS_KEY);
  sessionStorage.removeItem(CONVERSATIONS_KEY);
}

export function loadStoredOrderIds(): string[] {
  try {
    const raw = sessionStorage.getItem(ORDER_IDS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveStoredOrderIds(ids: string[]): void {
  sessionStorage.setItem(ORDER_IDS_KEY, JSON.stringify(ids));
}

export function loadStoredConversations(): ConversationRecord[] {
  try {
    const raw = sessionStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConversationRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveStoredConversations(conversations: ConversationRecord[]): void {
  sessionStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
}
