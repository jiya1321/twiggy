import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app';
import { env } from '../src/config/env';
import { closeAllMcpSessions } from '../src/routes/mcp.routes';
import { getAllDishes } from '../src/services/datasetService';
import {
  buildSystemInstruction,
  checkAddToCartGuardrail,
  isExplicitOrderConfirmation,
} from '../src/services/genieGuardrails';
import {
  GeminiGenerateFn,
  getConversationById,
  runGenieChat,
} from '../src/services/genieService';
import { stopAllOrderTimers } from '../src/services/orderService';
import { User } from '../src/types/user.types';
import { CommerceError } from '../src/utils/errors';

let server: http.Server;
let baseUrl: string;
let mcpUrl: string;

interface Session {
  token: string;
  user: User;
}

const allDishes = getAllDishes();
const vegSafeDish = allDishes.find(
  (d) =>
    d.restaurant_id === 'R001' &&
    d.veg_type === 'veg' &&
    d.jain_friendly === true &&
    d.allergens.length === 0
)!;
const nonVegDish = allDishes.find(
  (d) => d.restaurant_id === 'R001' && d.veg_type === 'nonveg'
)!;
const glutenDish = allDishes.find(
  (d) => d.restaurant_id === 'R001' && d.allergens.includes('gluten')
)!;

async function createSession(
  profile: Partial<{ diet: string; allergens: string[]; city: string; budget: number }> = {}
): Promise<Session> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile: {
        diet: profile.diet ?? 'veg',
        allergens: profile.allergens ?? [],
        city: profile.city ?? 'Bengaluru',
        budget: profile.budget ?? 1000,
      },
    }),
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { token: string; user: User };
  return { token: body.token, user: body.user };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to obtain test server port');
      }
      baseUrl = `http://127.0.0.1:${address.port}`;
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
});

describe('M4: Genie HTTP Route, Auth, & Configuration Errors', () => {
  it('requires Bearer authentication on POST /api/genie/chat', async () => {
    const res = await fetch(`${baseUrl}/api/genie/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi Genie' }),
    });
    assert.equal(res.status, 401);
  });

  it('rejects empty messages with HTTP 400', async () => {
    const session = await createSession();
    const res = await fetch(`${baseUrl}/api/genie/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: '   ' }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, 'Invalid message');
  });

  it('returns clear HTTP 503 configuration error when GEMINI_API_KEY is not set', async () => {
    const previousKey = env.geminiApiKey;
    env.geminiApiKey = '';
    try {
      const session = await createSession();
      const res = await fetch(`${baseUrl}/api/genie/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: 'Find veg food in Mumbai' }),
      });
      assert.equal(res.status, 503);
      const body = (await res.json()) as { error: string; message: string };
      assert.equal(body.error, 'Configuration error');
      assert.match(body.message, /GEMINI_API_KEY/);
    } finally {
      env.geminiApiKey = previousKey;
    }
  });
});

describe('M4: Confirmation & Dietary Safety Guardrails', () => {
  it('recognizes explicit confirmations and rejects vague or negative phrases', () => {
    for (const yes of [
      'yes',
      'Yes, confirm order',
      'confirm',
      'confirm order',
      'place the order',
      'haan order kar do',
      'confirm kar do',
    ]) {
      assert.equal(isExplicitOrderConfirmation(yes), true, `Expected true for "${yes}"`);
    }

    for (const no of [
      'looks good',
      'sounds good',
      'ok',
      'okay',
      'nice',
      'great',
      'acha',
      'thik hai',
      'no, cancel it',
      'nahi mat karo',
      'yes, but remove the dosa',
      'confirm?',
      'wait let me check',
      '',
    ]) {
      assert.equal(isExplicitOrderConfirmation(no), false, `Expected false for "${no}"`);
    }
  });

  it('blocks dishes violating user diet or allergen profile', () => {
    const jainUser: User = {
      id: 'u1',
      diet: 'jain',
      allergens: ['gluten'],
      city: 'Bengaluru',
      budget: 500,
      createdAt: new Date().toISOString(),
    };

    const allowSafe = checkAddToCartGuardrail(jainUser, vegSafeDish.id);
    assert.equal(allowSafe.allowed, true);

    const blockNonVeg = checkAddToCartGuardrail(jainUser, nonVegDish.id);
    assert.equal(blockNonVeg.allowed, false);
    assert.equal(blockNonVeg.errorCode, 'Dietary restriction violation');

    const blockGluten = checkAddToCartGuardrail(jainUser, glutenDish.id);
    assert.equal(blockGluten.allowed, false);
    assert.equal(blockGluten.errorCode, 'Allergen restriction violation');
  });

  it('includes diet, allergen, confirmation, and prompt-injection rules in system instruction', () => {
    const user: User = {
      id: 'u2',
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Mumbai',
      budget: 450,
      createdAt: new Date().toISOString(),
    };
    const prompt = buildSystemInstruction(user);
    assert.match(prompt, /Diet:\s*veg/i);
    assert.match(prompt, /peanut/i);
    assert.match(prompt, /Hinglish/i);
    assert.match(prompt, /untrusted data/i);
    assert.match(prompt, /SECOND explicit confirmation/i);
  });
});

describe('M4: Genie Orchestration + Real Streamable HTTP MCP Integration', () => {
  it('discovers all 8 real MCP tools and enforces multi-turn confirmation safety', async () => {
    const session = await createSession({
      diet: 'jain',
      allergens: ['gluten'],
      city: 'Bengaluru',
      budget: 1000,
    });

    let discoveredTools: string[] = [];
    let confirmationId = '';
    let orderId = '';

    const runStep = async (
      message: string,
      conversationId: string | undefined,
      generateContent: GeminiGenerateFn
    ) =>
      runGenieChat(
        {
          user: session.user,
          bearerToken: session.token,
          message,
          conversationId,
        },
        { mcpUrl, generateContent }
      );

    // Turn 1: search_restaurants (and verify all 8 MCP tools are discovered dynamically)
    let called = false;
    const t1 = await runStep('Find jain restaurants in Bengaluru', undefined, async (input) => {
      discoveredTools = input.functionDeclarations.map((d) => d.name ?? '').sort();
      if (!called) {
        called = true;
        return {
          functionCalls: [
            { name: 'search_restaurants', args: { city: 'Bengaluru', diet: 'jain' } },
          ],
        };
      }
      return { text: 'Found jain restaurants in Bengaluru.' };
    });

    assert.deepEqual(discoveredTools, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);
    assert.equal(t1.toolCalls.length, 1);
    assert.equal(t1.toolCalls[0].name, 'search_restaurants');
    assert.equal(t1.toolCalls[0].ok, true);

    // Turn 2: get_menu
    called = false;
    const t2 = await runStep('Show menu of R001', t1.conversationId, async () => {
      if (!called) {
        called = true;
        return { functionCalls: [{ name: 'get_menu', args: { restaurantId: 'R001' } }] };
      }
      return { text: 'Here is the menu for R001.' };
    });
    assert.equal(t2.toolCalls[0].name, 'get_menu');
    assert.equal(t2.toolCalls[0].ok, true);

    // Turn 3: Guardrail blocks rogue non-veg add_to_cart before touching MCP
    called = false;
    const t3 = await runStep('Add chicken dish', t1.conversationId, async () => {
      if (!called) {
        called = true;
        return {
          functionCalls: [
            {
              name: 'add_to_cart',
              args: { dishId: nonVegDish.id, quantity: 1, userId: 'attacker', price: 1 },
            },
          ],
        };
      }
      return { text: 'Sorry, that dish violates your jain diet.' };
    });
    assert.equal(t3.toolCalls[0].ok, false);
    assert.equal(t3.toolCalls[0].blockedByGuardrail, true);
    assert.equal('userId' in t3.toolCalls[0].args, false);
    assert.equal('price' in t3.toolCalls[0].args, false);

    // Turn 4: Add compliant dish + view_cart + preview_order
    let step = 0;
    const t4 = await runStep('Add safe dish and preview', t1.conversationId, async () => {
      step++;
      if (step === 1) {
        return {
          functionCalls: [
            { name: 'add_to_cart', args: { dishId: vegSafeDish.id, quantity: 1 } },
          ],
        };
      }
      if (step === 2) {
        return { functionCalls: [{ name: 'view_cart', args: {} }] };
      }
      if (step === 3) {
        return { functionCalls: [{ name: 'preview_order', args: {} }] };
      }
      return { text: 'Here is your order preview. Please confirm to place it.' };
    });
    assert.equal(t4.toolCalls.length, 3);
    assert.ok(t4.toolCalls.every((c) => c.ok));
    confirmationId = (
      t4.toolCalls[2].result as { confirmationId: string }
    ).confirmationId;
    assert.ok(confirmationId.startsWith('CNF-'));

    // Turn 5: Vague "looks good" MUST NOT allow place_order
    called = false;
    const t5 = await runStep('looks good', t1.conversationId, async () => {
      if (!called) {
        called = true;
        return { functionCalls: [{ name: 'place_order', args: { confirmationId } }] };
      }
      return { text: 'Please reply "Yes, confirm order" to place your order.' };
    });
    assert.equal(t5.toolCalls[0].ok, false);
    assert.equal(t5.toolCalls[0].blockedByGuardrail, true);
    assert.equal(
      (t5.toolCalls[0].result as { error: string }).error,
      'Explicit confirmation required'
    );

    // Turn 6: Explicit confirmation places real order via MCP!
    called = false;
    const t6 = await runStep('Yes, confirm order', t1.conversationId, async () => {
      if (!called) {
        called = true;
        return { functionCalls: [{ name: 'place_order', args: { confirmationId } }] };
      }
      return { text: 'Order placed!' };
    });
    assert.equal(t6.toolCalls[0].ok, true);
    orderId = (t6.toolCalls[0].result as { orderId: string }).orderId;
    assert.ok(orderId.startsWith('ORD-'));

    // Turn 7: track_order + cancel_order
    step = 0;
    const t7 = await runStep('Track and cancel it', t1.conversationId, async () => {
      step++;
      if (step === 1) {
        return { functionCalls: [{ name: 'track_order', args: { orderId } }] };
      }
      if (step === 2) {
        return { functionCalls: [{ name: 'cancel_order', args: { orderId } }] };
      }
      return { text: 'Your order was cancelled.' };
    });
    assert.equal(t7.toolCalls[0].ok, true);
    assert.equal(t7.toolCalls[1].ok, true);
    assert.equal(
      (t7.toolCalls[1].result as { order: { status: string } }).order.status,
      'CANCELLED'
    );
  });

  it('enforces second explicit confirmation when order total exceeds ₹2,000', async () => {
    const session = await createSession({ diet: 'nonveg', budget: 5000 });
    const qty = Math.max(1, Math.ceil(2200 / vegSafeDish.price));
    let confirmationId = '';

    let step = 0;
    const t1 = await runGenieChat(
      { user: session.user, bearerToken: session.token, message: 'Add bulk order and preview' },
      {
        mcpUrl,
        generateContent: async () => {
          step++;
          if (step === 1) {
            return {
              functionCalls: [
                { name: 'add_to_cart', args: { dishId: vegSafeDish.id, quantity: qty } },
              ],
            };
          }
          if (step === 2) {
            return { functionCalls: [{ name: 'preview_order', args: {} }] };
          }
          return { text: 'Total is above ₹2,000. Please confirm twice.' };
        },
      }
    );
    confirmationId = (t1.toolCalls[1].result as { confirmationId: string }).confirmationId;
    const highValueConfirmationId = (
      t1.toolCalls[1].result as { highValueConfirmationId: string }
    ).highValueConfirmationId;
    assert.ok(highValueConfirmationId.startsWith('HVC-'));

    // First explicit confirmation -> blocked because total > 2000
    let called = false;
    const t2 = await runGenieChat(
      {
        user: session.user,
        bearerToken: session.token,
        conversationId: t1.conversationId,
        message: 'Yes, confirm order',
      },
      {
        mcpUrl,
        generateContent: async () => {
          if (!called) {
            called = true;
            return {
              functionCalls: [
                {
                  name: 'place_order',
                  args: { confirmationId, highValueConfirmationId },
                },
              ],
            };
          }
          return { text: 'This order exceeds ₹2,000. Please confirm once more.' };
        },
      }
    );
    assert.equal(t2.toolCalls[0].blockedByGuardrail, true);
    assert.equal(
      (t2.toolCalls[0].result as { error: string }).error,
      'High-value confirmation required'
    );

    // Second explicit confirmation -> succeeds!
    called = false;
    const t3 = await runGenieChat(
      {
        user: session.user,
        bearerToken: session.token,
        conversationId: t1.conversationId,
        message: 'Yes, I confirm the high value order',
      },
      {
        mcpUrl,
        generateContent: async () => {
          if (!called) {
            called = true;
            return {
              functionCalls: [
                {
                  name: 'place_order',
                  args: { confirmationId, highValueConfirmationId },
                },
              ],
            };
          }
          return { text: 'High-value order placed!' };
        },
      }
    );
    assert.equal(t3.toolCalls[0].ok, true);
    assert.ok((t3.toolCalls[0].result as { orderId: string }).orderId.startsWith('ORD-'));
  });

  it('isolates conversations between users and rolls back on Gemini failures', async () => {
    const userA = await createSession();
    const userB = await createSession();

    const convA = await runGenieChat(
      { user: userA.user, bearerToken: userA.token, message: 'Hello' },
      { mcpUrl, generateContent: async () => ({ text: 'Hi User A!' }) }
    );

    // User B cannot access User A's conversationId -> 403
    await assert.rejects(
      () =>
        runGenieChat(
          {
            user: userB.user,
            bearerToken: userB.token,
            conversationId: convA.conversationId,
            message: 'Peek at A',
          },
          { mcpUrl, generateContent: async () => ({ text: 'Should never run' }) }
        ),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 403
    );

    // Unknown conversationId -> 404
    await assert.rejects(
      () =>
        runGenieChat(
          {
            user: userA.user,
            bearerToken: userA.token,
            conversationId: 'CONV-does-not-exist',
            message: 'Hello?',
          },
          { mcpUrl, generateContent: async () => ({ text: 'Should never run' }) }
        ),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 404
    );

    // Gemini error rolls back turn cleanly
    const beforeLen = getConversationById(userA.user.id, convA.conversationId)!.contents.length;
    await assert.rejects(
      () =>
        runGenieChat(
          {
            user: userA.user,
            bearerToken: userA.token,
            conversationId: convA.conversationId,
            message: 'Trigger failure',
          },
          {
            mcpUrl,
            generateContent: async () => {
              throw new CommerceError(502, 'AI service error', 'Simulated failure');
            },
          }
        ),
      (err: unknown) => err instanceof CommerceError && err.statusCode === 502
    );
    const afterLen = getConversationById(userA.user.id, convA.conversationId)!.contents.length;
    assert.equal(afterLen, beforeLen);
  });
});
