import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import app from '../src/app';
import { env } from '../src/config/env';
import { getAllRestaurants, getDishesByRestaurant } from '../src/services/datasetService';
import {
  reloadOrdersFromStore,
  stopAllOrderTimers,
  transitionOrderStatus,
} from '../src/services/orderService';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiggy-sim-test-'));
const tempStoreFile = path.join(tempDir, 'orders.json');

let server: http.Server;
let baseUrl: string;
const originalDelays = { ...env.orderStageDelaysMs };
const originalOrderStorePath = process.env.ORDER_STORE_PATH;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function jsonRequest(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

function getSafeOpenDish() {
  for (const r of getAllRestaurants()) {
    if (!r.is_open) continue;
    const dish = getDishesByRestaurant(r.id).find(
      (d) => d.veg_type === 'veg' && d.allergens.length === 0
    );
    if (dish) return { restaurant: r, dish };
  }
  throw new Error('No open veg dish found.');
}

async function createSession(city: string): Promise<{ token: string; userId: string }> {
  const res = await jsonRequest('/api/eval/token', {
    method: 'POST',
    body: { profile: { diet: 'veg', allergens: [], city, budget: 1000 } },
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.token as string,
    userId: (res.body.user as { id: string }).id,
  };
}

async function placeOrder(token: string, dishId: string): Promise<string> {
  assert.equal(
    (
      await jsonRequest('/api/cart/items', {
        method: 'POST',
        token,
        body: { dishId, quantity: 1 },
      })
    ).status,
    200
  );
  const preview = await jsonRequest('/api/orders/preview', { method: 'POST', token });
  assert.equal(preview.status, 200);
  const placed = await jsonRequest('/api/orders', {
    method: 'POST',
    token,
    body: {
      confirmationId: preview.body.confirmation_id,
      ...(preview.body.high_value_confirmation_id
        ? { highValueConfirmationId: preview.body.high_value_confirmation_id }
        : {}),
    },
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.status, 'PLACED');
  return placed.body.order_id as string;
}

describe('Automatic Order Lifecycle Simulator', () => {
  before(async () => {
    process.env.ORDER_STORE_PATH = tempStoreFile;
    // Fast per-stage delays so real backend timers complete full lifecycle in < 0.5s.
    env.orderStageDelaysMs.ACCEPTED = 60;
    env.orderStageDelaysMs.PREPARING = 60;
    env.orderStageDelaysMs.OUT_FOR_DELIVERY = 60;
    env.orderStageDelaysMs.DELIVERED = 60;

    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    stopAllOrderTimers();
    env.orderStageDelaysMs = originalDelays;
    if (originalOrderStorePath === undefined) {
      delete process.env.ORDER_STORE_PATH;
    } else {
      process.env.ORDER_STORE_PATH = originalOrderStorePath;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('automatically progresses an order PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED via backend timers', async () => {
    const { restaurant, dish } = getSafeOpenDish();
    const { token } = await createSession(restaurant.city);

    const orderId = await placeOrder(token, dish.id);

    // Wait long enough for all 4 automatic transitions (4 * 60ms = 240ms + buffer)
    let latest: Record<string, unknown> | null = null;
    for (let i = 0; i < 20; i++) {
      await sleep(50);
      const tracked = await jsonRequest(`/api/orders/${orderId}`, { token });
      assert.equal(tracked.status, 200);
      latest = tracked.body;
      if (latest.status === 'DELIVERED') break;
    }

    assert.ok(latest);
    assert.equal(latest.status, 'DELIVERED');
    assert.equal(latest.can_cancel, false);
    const history = latest.status_history as Array<{ status: string; timestamp: string }>;
    assert.deepEqual(
      history.map((h) => h.status),
      ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']
    );
    // Every stage has a valid ISO timestamp and zero duplicate statuses.
    assert.equal(new Set(history.map((h) => h.status)).size, 5);
    for (const h of history) {
      assert.ok(Number.isFinite(Date.parse(h.timestamp)));
    }
  });

  it('stops progression permanently when an eligible order is cancelled', async () => {
    const { restaurant, dish } = getSafeOpenDish();
    const { token } = await createSession(restaurant.city);

    // Temporarily give us enough time to cancel cleanly while PLACED
    env.orderStageDelaysMs.ACCEPTED = 120;
    const orderId = await placeOrder(token, dish.id);
    const cancelled = await jsonRequest(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      token,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');

    await sleep(220);
    const afterWait = await jsonRequest(`/api/orders/${orderId}`, { token });
    assert.equal(afterWait.status, 200);
    assert.equal(afterWait.body.status, 'CANCELLED');
    assert.equal(afterWait.body.can_cancel, false);
    const statuses = (afterWait.body.status_history as Array<{ status: string }>).map(
      (h) => h.status
    );
    assert.deepEqual(statuses, ['PLACED', 'CANCELLED']);
    env.orderStageDelaysMs.ACCEPTED = 60;
  });

  it('rejects invalid and duplicate status transitions strictly', async () => {
    const { restaurant, dish } = getSafeOpenDish();
    const { token } = await createSession(restaurant.city);

    env.orderStageDelaysMs.ACCEPTED = 5000;
    const orderId = await placeOrder(token, dish.id);

    // Cannot skip straight from PLACED -> DELIVERED
    assert.throws(
      () => transitionOrderStatus(orderId, 'DELIVERED'),
      /Cannot transition order .* from "PLACED" to "DELIVERED"/
    );
    // Cannot repeat PLACED
    assert.throws(
      () => transitionOrderStatus(orderId, 'PLACED'),
      /Cannot transition order .* from "PLACED" to "PLACED"/
    );

    // Valid step to ACCEPTED
    const accepted = transitionOrderStatus(orderId, 'ACCEPTED');
    assert.equal(accepted.status, 'ACCEPTED');
    // Cannot move backward to PLACED or repeat ACCEPTED
    assert.throws(
      () => transitionOrderStatus(orderId, 'ACCEPTED'),
      /Cannot transition order .* from "ACCEPTED" to "ACCEPTED"/
    );
    assert.throws(
      () => transitionOrderStatus(orderId, 'PLACED'),
      /Cannot transition order .* from "ACCEPTED" to "PLACED"/
    );

    stopAllOrderTimers();
    env.orderStageDelaysMs.ACCEPTED = 60;
  });

  it('persists orders, migrates legacy CONFIRMED -> ACCEPTED, and catches up overdue transitions on restart', async () => {
    const { restaurant, dish } = getSafeOpenDish();
    const { token, userId } = await createSession(restaurant.city);
    const pastIso = new Date(Date.now() - 5000).toISOString();
    const legacyOrderId = 'ORD-legacy-restart-check';

    fs.writeFileSync(
      tempStoreFile,
      JSON.stringify({
        version: 1,
        orders: {
          [legacyOrderId]: {
            order_id: legacyOrderId,
            user_id: userId,
            confirmation_id: 'CNF-legacy',
            restaurant: {
              id: restaurant.id,
              name: restaurant.name,
              city: restaurant.city,
              cuisine: restaurant.cuisine,
              is_open: true,
            },
            items: [
              {
                dish_id: dish.id,
                restaurant_id: restaurant.id,
                name: dish.name,
                veg_type: dish.veg_type,
                jain_friendly: dish.jain_friendly,
                unit_price: dish.price,
                quantity: 1,
                line_total: dish.price,
                prep_minutes: dish.prep_minutes,
              },
            ],
            subtotal: dish.price,
            delivery_fee: 30,
            tax_rate: 0.05,
            taxes: Number((dish.price * 0.05).toFixed(2)),
            total: Number((dish.price + 30 + dish.price * 0.05).toFixed(2)),
            eta: { prep_minutes: dish.prep_minutes, travel_minutes: 15, total_minutes: dish.prep_minutes + 15, travel_time_source: 'default' },
            status: 'CONFIRMED',
            can_cancel: true,
            status_history: [
              { status: 'PLACED', timestamp: pastIso },
              { status: 'CONFIRMED', timestamp: pastIso },
            ],
            created_at: pastIso,
            updated_at: pastIso,
          },
        },
      }),
      'utf-8'
    );

    // Simulate backend restart reload
    reloadOrdersFromStore();
    const tracked = await jsonRequest(`/api/orders/${legacyOrderId}`, { token });
    assert.equal(tracked.status, 200);
    assert.equal(tracked.body.status, 'DELIVERED');
    const history = (tracked.body.status_history as Array<{ status: string }>).map(
      (h) => h.status
    );
    assert.deepEqual(history, [
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
  });

  it('exposes complete structured fields via the real MCP track_order tool and isolates users', async () => {
    const { restaurant, dish } = getSafeOpenDish();
    const userA = await createSession(restaurant.city);
    const userB = await createSession(restaurant.city);

    env.orderStageDelaysMs.ACCEPTED = 5000;
    const orderId = await placeOrder(userA.token, dish.id);

    const mcpClientA = new Client({ name: 'sim-test-a', version: '1.0.0' });
    const transportA = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${userA.token}` } },
    });
    await mcpClientA.connect(transportA);

    const mcpClientB = new Client({ name: 'sim-test-b', version: '1.0.0' });
    const transportB = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${userB.token}` } },
    });
    await mcpClientB.connect(transportB);

    try {
      const trackRes = await mcpClientA.callTool({
        name: 'track_order',
        arguments: { orderId },
      });
      assert.ok(!trackRes.isError);
      const structured = trackRes.structuredContent as Record<string, unknown>;
      assert.equal(structured.orderId, orderId);
      assert.equal(structured.status, 'PLACED');
      assert.ok(Array.isArray(structured.items));
      assert.equal(typeof structured.total, 'number');
      assert.ok(structured.restaurant && typeof structured.restaurant === 'object');
      assert.ok(Array.isArray(structured.statusHistory));
      assert.equal(typeof structured.lastUpdated, 'string');
      // Never leak user_id in MCP response
      assert.equal((structured.order as Record<string, unknown>).user_id, undefined);

      // User B must be blocked from tracking User A's order via MCP
      const otherTrack = await mcpClientB.callTool({
        name: 'track_order',
        arguments: { orderId },
      });
      assert.equal(otherTrack.isError, true);
    } finally {
      await mcpClientA.close();
      await mcpClientB.close();
      stopAllOrderTimers();
      env.orderStageDelaysMs.ACCEPTED = 60;
    }
  });
});
