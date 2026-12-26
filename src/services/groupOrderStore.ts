import fs from 'fs';
import path from 'path';
import { GroupOrder } from '../types/groupOrder.types';

export interface PersistedGroupOrderData {
  version: 1;
  groups: Record<string, GroupOrder>;
}

const DEFAULT_STORE_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  'data',
  'group-orders.json'
);

export function getGroupOrderStorePath(): string {
  const custom = process.env.GROUP_ORDER_STORE_PATH?.trim();
  return custom ? path.resolve(custom) : DEFAULT_STORE_PATH;
}

export function loadGroupOrderStore(): PersistedGroupOrderData {
  const storePath = getGroupOrderStorePath();
  if (!fs.existsSync(storePath)) {
    return { version: 1, groups: {} };
  }
  const raw = fs.readFileSync(storePath, 'utf-8').trim();
  if (!raw) {
    return { version: 1, groups: {} };
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { version: 1, groups: {} };
  }
  const record = parsed as Partial<PersistedGroupOrderData>;
  return {
    version: 1,
    groups:
      record.groups && typeof record.groups === 'object' ? { ...record.groups } : {},
  };
}

export function saveGroupOrderStore(data: PersistedGroupOrderData): void {
  const storePath = getGroupOrderStorePath();
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, storePath);
}
