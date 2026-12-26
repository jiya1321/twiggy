import fs from 'fs';
import path from 'path';
import { GenieConversation, UserMemorySummary } from '../types/genie.types';

export interface PersistedConversationData {
  version: 1;
  conversations: Record<string, GenieConversation>;
  memories: Record<string, UserMemorySummary>;
}

const DEFAULT_STORE_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  'data',
  'conversations.json'
);

export function getConversationStorePath(): string {
  const custom = process.env.CONVERSATION_STORE_PATH?.trim();
  return custom ? path.resolve(custom) : DEFAULT_STORE_PATH;
}

function emptyData(): PersistedConversationData {
  return {
    version: 1,
    conversations: {},
    memories: {},
  };
}

export function loadConversationStore(): PersistedConversationData {
  const storePath = getConversationStorePath();
  if (!fs.existsSync(storePath)) {
    return emptyData();
  }

  const raw = fs.readFileSync(storePath, 'utf-8').trim();
  if (!raw) {
    return emptyData();
  }

  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return emptyData();
  }

  const record = parsed as Partial<PersistedConversationData>;
  return {
    version: 1,
    conversations:
      record.conversations && typeof record.conversations === 'object'
        ? { ...record.conversations }
        : {},
    memories:
      record.memories && typeof record.memories === 'object'
        ? { ...record.memories }
        : {},
  };
}

export function saveConversationStore(data: PersistedConversationData): void {
  const storePath = getConversationStorePath();
  fs.mkdirSync(path.dirname(storePath), { recursive: true });

  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, storePath);
}
