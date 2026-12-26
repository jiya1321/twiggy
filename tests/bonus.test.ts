import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'twiggy-bonus-'));
process.env.AUTH_STORE_PATH = path.join(tmpDir, 'auth.json');
process.env.CONVERSATION_STORE_PATH = path.join(tmpDir, 'conv.json');
process.env.ORDER_STORE_PATH = path.join(tmpDir, 'orders.json');
process.env.GROUP_ORDER_STORE_PATH = path.join(tmpDir, 'groups.json');

import app from '../src/app';
import { closeAllMcpSessions } from '../src/routes/mcp.routes';
import { getAllDishes } from '../src/services/datasetService';
import {
  buildSystemInstruction,
  detectUserLanguage,
  isExplicitOrderConfirmation,
} from '../src/services/genieGuardrails';
import {
  reloadConversationStoreFromDisk,
  runGenieChat,
} from '../src/services/genieService';
import { stopAllOrderTimers } from '../src/services/orderService';
import {
  classifyWeather,
  getWeatherRecommendationsForUser,
} from '../src/services/weatherService';
import { GenieStreamEvent } from '../src/types/genie.types';
import { User } from '../src/types/user.types';

let server: http.Server;
let baseUrl: string;
let mcpUrl: string;

const allDishes = getAllDishes();
const safeVegDish = allDishes.find(
  (d) =>
    d.restaurant_id === 'R001' &&
    d.veg_type === 'veg' &&
    d.jain_friendly === true &&
    d.allergens.length === 0
)!;
const nonVegDish = allDishes.find(
  (d) => d.restaurant_id === 'R001' && d.veg_type === 'nonveg'
)!;

async function api(
  method: string,
  urlPath: string,
  options?: { token?: string; body?: unknown }
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options?.token) headers.Authorization = `Bearer ${options.token}`;
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function signup(
  name: string,
  email: string,
  profile?: { diet: string; allergens: string[]; city: string; budget: number }
): Promise<{ token: string; user: User }> {
  const res = await api('POST', '/api/auth/signup', {
    body: { name, email, password: 'StrongPassword123', profile },
  });
  assert.equal(res.status, 201);
  return {
    token: String(res.body.token),
    user: res.body.user as unknown as User,
  };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('No server port');
      baseUrl = `http://127.0.0.1:${addr.port}`;
      mcpUrl = `${baseUrl}/mcp`;
      resolve();
    });
  });
});

after(async () => {
  await closeAllMcpSessions();
  stopAllOrderTimers();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.AUTH_STORE_PATH;
  delete process.env.CONVERSATION_STORE_PATH;
  delete process.env.ORDER_STORE_PATH;
  delete process.env.GROUP_ORDER_STORE_PATH;
});

describe('Bonus Features (1–7)', () => {
  it('1 & 2. emits real-time MCP tool trace events and persists conversation memory per user', async () => {
    const userA = await signup('Aarav', 'bonus-a@example.com', {
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 800,
    });
    const userB = await signup('Diya', 'bonus-b@example.com', {
      diet: 'veg',
      allergens: [],
      city: 'Mumbai',
      budget: 800,
    });

    const events: GenieStreamEvent[] = [];
    let step = 0;

    const r1 = await runGenieChat(
      {
        user: userA.user,
        bearerToken: userA.token,
        message: 'mujhe veg food chahiye Bengaluru mein',
        onEvent: (ev) => events.push(ev),
      },
      {
        mcpUrl,
        generateContent: async () => {
          step++;
          if (step === 1) {
            return {
              functionCalls: [
                { name: 'search_restaurants', args: { city: 'Bengaluru', diet: 'veg' } },
              ],
            };
          }
          return { text: 'Bengaluru mein badhiya veg restaurants mil gaye!' };
        },
      }
    );

    // Live tool trace events emitted with real duration & status
    const startEv = events.find((e) => e.type === 'tool_start');
    const endEv = events.find((e) => e.type === 'tool_end');
    assert.ok(startEv && startEv.type === 'tool_start');
    assert.equal(startEv.toolCall.status, 'running');
    assert.equal(startEv.toolCall.name, 'search_restaurants');
    assert.ok(endEv && endEv.type === 'tool_end');
    assert.equal(endEv.toolCall.status, 'success');
    assert.ok(typeof endEv.toolCall.durationMs === 'number');
    assert.equal(r1.language, 'hinglish');

    // Simulate backend restart -> conversation still exists for User A only!
    reloadConversationStoreFromDisk();

    const listA = await api('GET', '/api/genie/conversations', { token: userA.token });
    assert.equal(listA.status, 200);
    assert.equal(listA.body.count, 1);

    const listB = await api('GET', '/api/genie/conversations', { token: userB.token });
    assert.equal(listB.status, 200);
    assert.equal(listB.body.count, 0);

    const stealConv = await api('GET', `/api/genie/conversations/${r1.conversationId}`, {
      token: userB.token,
    });
    assert.equal(stealConv.status, 403);

    const delA = await api('DELETE', `/api/genie/conversations/${r1.conversationId}`, {
      token: userA.token,
    });
    assert.equal(delA.status, 200);
  });

  it('3. detects Hinglish, Hindi, and English and mirrors confirmation safety rules', () => {
    assert.equal(detectUserLanguage('mujhe veg food chahiye'), 'hinglish');
    assert.equal(detectUserLanguage('cart mein add karo'), 'hinglish');
    assert.equal(detectUserLanguage('order track karo'), 'hinglish');
    assert.equal(detectUserLanguage('मुझे वेज खाना चाहिए'), 'hi');
    assert.equal(detectUserLanguage('Find veg restaurants in Mumbai'), 'en');

    assert.equal(isExplicitOrderConfirmation('haan order confirm kar do'), true);
    assert.equal(isExplicitOrderConfirmation('thik hai'), false);
    assert.equal(isExplicitOrderConfirmation('nahi mat karo'), false);

    const sampleUser: User = {
      id: 'u-mem',
      name: 'Rohan',
      email: 'rohan@example.com',
      diet: 'veg',
      allergens: [],
      city: 'Delhi',
      budget: 500,
      profileCompleted: true,
      createdAt: new Date().toISOString(),
    };
    const prompt = buildSystemInstruction(
      sampleUser,
      {
        userId: 'u-mem',
        recentCuisines: ['South Indian'],
        updatedAt: new Date().toISOString(),
        lastOrder: {
          orderId: 'ORD-1',
          restaurantId: 'R001',
          restaurantName: 'Chaat Hub 1',
          items: [{ dishId: 'D0001', name: 'Mysore Masala Dosa', quantity: 1, unitPrice: 343 }],
          total: 390.15,
          orderedAt: new Date().toISOString(),
        },
      },
      'hinglish'
    );
    assert.match(prompt, /same as last time/i);
    assert.match(prompt, /Mysore Masala Dosa/);
    assert.match(prompt, /Hinglish/i);
  });

  it('4 & 6. lists user orders via GET /api/orders and enforces strict weather diet/allergen guardrails', async () => {
    const jainUser = await signup('Ananya', 'bonus-jain@example.com', {
      diet: 'jain',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 600,
    });

    // Weather classification
    assert.equal(classifyWeather(24, 63).category, 'rainy');
    assert.equal(classifyWeather(36, 0).category, 'hot');
    assert.equal(classifyWeather(16, 1).category, 'cool');

    // Recommendations with simulated rainy weather MUST still respect jain + no peanut!
    const recs = await getWeatherRecommendationsForUser(jainUser.user, {
      weatherOverride: {
        city: 'Bengaluru',
        temperatureC: 22,
        weatherCode: 63,
        condition: 'Rainy',
        category: 'rainy',
        source: 'open-meteo',
        fetchedAt: new Date().toISOString(),
      },
      limit: 6,
    });
    assert.equal(recs.isRecommendation, true);
    assert.match(recs.label, /Weather-based recommendation/i);
    assert.ok(recs.recommendedDishes.length > 0);
    for (const item of recs.recommendedDishes) {
      assert.equal(item.dish.veg_type, 'veg');
      assert.equal(item.dish.jain_friendly, true);
      assert.equal(item.dish.allergens.includes('peanut'), false);
    }

    // Protected weather route rejects missing token
    const unauth = await api('GET', '/api/weather/recommendations');
    assert.equal(unauth.status, 401);

    // Place an order and confirm GET /api/orders lists it for jainUser only
    await api('POST', '/api/cart/items', {
      token: jainUser.token,
      body: { dishId: safeVegDish.id, quantity: 1 },
    });
    const prev = await api('POST', '/api/orders/preview', { token: jainUser.token });
    const placed = await api('POST', '/api/orders', {
      token: jainUser.token,
      body: { confirmationId: prev.body.confirmation_id },
    });
    assert.equal(placed.status, 201);

    const myOrders = await api('GET', '/api/orders', { token: jainUser.token });
    assert.equal(myOrders.status, 200);
    assert.equal(myOrders.body.count, 1);

    // Memory should now record lastOrder!
    const mem = await api('GET', '/api/genie/memory', { token: jainUser.token });
    assert.equal(mem.status, 200);
    assert.ok((mem.body.memory as { lastOrder?: { orderId: string } }).lastOrder?.orderId);
  });

  it('7. supports full Group Ordering with invite code, participant tracking, guardrails, and owner confirmation', async () => {
    const owner = await signup('Host Raj', 'group-host@example.com', {
      diet: 'nonveg',
      allergens: [],
      city: 'Bengaluru',
      budget: 2000,
    });
    const member = await signup('Friend Neha', 'group-neha@example.com', {
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
    });
    const outsider = await signup('Stranger', 'group-out@example.com', {
      diet: 'veg',
      allergens: [],
      city: 'Bengaluru',
      budget: 500,
    });

    // Owner creates group
    const created = await api('POST', '/api/groups', {
      token: owner.token,
      body: { restaurantId: 'R001', title: 'Office Lunch' },
    });
    assert.equal(created.status, 201);
    const groupId = String(created.body.group_id);
    const inviteCode = String(created.body.invite_code);
    assert.match(inviteCode, /^GRP-/);

    // Outsider cannot read group
    const outRead = await api('GET', `/api/groups/${groupId}`, { token: outsider.token });
    assert.equal(outRead.status, 403);

    // Neha joins via invite code
    const joined = await api('POST', '/api/groups/join', {
      token: member.token,
      body: { inviteCode },
    });
    assert.equal(joined.status, 200);
    assert.equal((joined.body.participants as unknown[]).length, 2);

    // Neha (veg) tries to add nonveg dish -> blocked by guardrail (422)
    const badAdd = await api('POST', `/api/groups/${groupId}/items`, {
      token: member.token,
      body: { dishId: nonVegDish.id, quantity: 1 },
    });
    assert.equal(badAdd.status, 422);

    // Owner adds nonveg dish, Neha adds safe veg dish
    const ownerAdd = await api('POST', `/api/groups/${groupId}/items`, {
      token: owner.token,
      body: { dishId: nonVegDish.id, quantity: 1 },
    });
    assert.equal(ownerAdd.status, 200);

    const nehaAdd = await api('POST', `/api/groups/${groupId}/items`, {
      token: member.token,
      body: { dishId: safeVegDish.id, quantity: 1 },
    });
    assert.equal(nehaAdd.status, 200);
    const items = nehaAdd.body.items as Array<{ added_by: { name: string } }>;
    assert.equal(items.length, 2);
    assert.deepEqual(
      items.map((i) => i.added_by.name),
      ['Host Raj', 'Friend Neha']
    );

    // Participant cannot place final group order -> 403
    const nehaPlace = await api('POST', `/api/groups/${groupId}/place`, {
      token: member.token,
      body: { confirmed: true },
    });
    assert.equal(nehaPlace.status, 403);

    // Owner must explicitly confirm -> 409 without confirmed: true
    const unconfirmed = await api('POST', `/api/groups/${groupId}/place`, {
      token: owner.token,
      body: {},
    });
    assert.equal(unconfirmed.status, 409);

    // Owner places group order -> 201 and appears in owner's /api/orders!
    const placed = await api('POST', `/api/groups/${groupId}/place`, {
      token: owner.token,
      body: { confirmed: true },
    });
    assert.equal(placed.status, 201);
    const orderId = String((placed.body.order as { order_id: string }).order_id);

    const ownerOrders = await api('GET', '/api/orders', { token: owner.token });
    assert.ok(
      (ownerOrders.body.orders as Array<{ order_id: string }>).some(
        (o) => o.order_id === orderId
      )
    );
  });
});
