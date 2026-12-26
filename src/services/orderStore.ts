import fs from 'fs';
import path from 'path';
import { Order } from '../types/commerce.types';

export interface PersistedOrderData {
  version: 1;
  orders: Record<string, Order>;
}

const DEFAULT_STORE_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  'data',
  'orders.json'
);

export function getOrderStorePath(): string {
  const custom = process.env.ORDER_STORE_PATH?.trim();
  return custom ? path.resolve(custom) : DEFAULT_STORE_PATH;
}

export function loadOrderStore(): PersistedOrderData {
  const storePath = getOrderStorePath();
  if (!fs.existsSync(storePath)) {
    return { version: 1, orders: {} };
  }
  const raw = fs.readFileSync(storePath, 'utf-8').trim();
  if (!raw) {
    return { version: 1, orders: {} };
  }
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { version: 1, orders: {} };
  }
  const record = parsed as Partial<PersistedOrderData>;
  return {
    version: 1,
    orders:
      record.orders && typeof record.orders === 'object' ? { ...record.orders } : {},
  };
}

export function saveOrderStore(data: PersistedOrderData): void {
  const storePath = getOrderStorePath();
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, storePath);
}
