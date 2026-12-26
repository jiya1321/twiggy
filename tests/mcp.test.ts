import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import app from '../src/app';
import { closeAllMcpSessions } from '../src/routes/mcp.routes';
import { getDishById } from '../src/services/datasetService';
import { stopAllOrderTimers } from '../src/services/orderService';

let server: http.Server;
let baseUrl: string;
let mcpUrl: URL;

interface UserSession {
  token: string;
  userId: string;
}

const EXPECTED_TOOLS = [
  'add_to_cart',
  'cancel_order',
  'get_menu',
  'place_order',
  'preview_order',
  'search_restaurants',
  'track_order',
  'view_cart',
];

async function createUserSession(city = 'Bengaluru', diet = 'veg'): Promise<UserSession> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile: { diet, allergens: [], city, budget: 1000 },
    }),
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { token: string; user: { id: string } };
  return { token: body.token, userId: body.user.id };
}

async function connectMcpClient(
  token: string
): Promise<{ client: Client; transport: StreamableHTTPClientTransport }> {
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const client = new Client({
    name: 'twiggy-genie-test-client',
    version: '1.0.0',
  });

  await client.connect(transport);
  return { client, transport };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to obtain test server port');
      }
      baseUrl = `http://127.0.0.1:${address.port}`;
      mcpUrl = new URL(`${baseUrl}/mcp`);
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

describe('M3: Remote MCP Server (Streamable HTTP)', () => {
  it('rejects missing and invalid bearer tokens on POST/GET/DELETE /mcp with HTTP 401', async () => {
    for (const method of ['POST', 'GET', 'DELETE']) {
      const res = await fetch(mcpUrl, { method });
      assert.equal(res.status, 401, `${method} /mcp without token must return 401`);
    }

    const badTokenRes = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer invalid-token-xyz',
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'bad-client', version: '1.0.0' },
        },
      }),
    });
    assert.equal(badTokenRes.status, 401);
  });

  it('connects via StreamableHTTPClientTransport and lists all 8 tools without userId inputs', async () => {
    const user = await createUserSession();
    const { client, transport } = await connectMcpClient(user.token);

    try {
      assert.ok(transport.sessionId, 'Server should assign a session ID');

      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name).sort();
      assert.deepEqual(names, EXPECTED_TOOLS);

      // Verify no tool accepts userId or price as an input argument.
      for (const tool of tools) {
        const props = (tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {};
        assert.equal('userId' in props, false, `${tool.name} must not accept userId`);
        assert.equal('price' in props, false, `${tool.name} must not accept price`);
      }

      const instructions = client.getInstructions() ?? '';
      assert.match(instructions, /untrusted data/i);
      assert.match(instructions, /preview_order/i);
    } finally {
      await transport.terminateSession();
      await client.close();
    }
  });

  it('executes full search -> menu -> cart -> preview -> place -> track -> cancel flow', async () => {
    const user = await createUserSession();
    const { client, transport } = await connectMcpClient(user.token);
    const dishD0001 = getDishById('D0001')!;

    try {
      // 1. search_restaurants
      const searchRes = await client.callTool({
        name: 'search_restaurants',
        arguments: {
          city: 'Bengaluru',
          diet: 'jain',
          maxPrice: 400,
          minRating: 4.0,
          maxETA: 45,
        },
      });
      assert.notEqual(searchRes.isError, true);
      const searchData = searchRes.structuredContent as {
        ok: boolean;
        count: number;
        restaurants: Array<{ city: string }>;
      };
      assert.equal(searchData.ok, true);
      assert.ok(searchData.count > 0);
      assert.ok(searchData.restaurants.every((r) => r.city === 'Bengaluru'));

      // 2. get_menu (valid + invalid) — strictly filtered for this veg user
      const menuRes = await client.callTool({
        name: 'get_menu',
        arguments: { restaurantId: 'R001' },
      });
      assert.notEqual(menuRes.isError, true);
      const menuData = menuRes.structuredContent as {
        ok: boolean;
        count: number;
        dishes: Array<{ veg_type: string }>;
      };
      assert.equal(menuData.ok, true);
      assert.ok(menuData.count > 0 && menuData.count <= 25);
      assert.ok(menuData.dishes.every((d) => d.veg_type === 'veg'));

      const badMenuRes = await client.callTool({
        name: 'get_menu',
        arguments: { restaurantId: 'R999' },
      });
      assert.equal(badMenuRes.isError, true);

      // 3. add_to_cart
      const addRes = await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 2 },
      });
      assert.notEqual(addRes.isError, true);
      const addData = addRes.structuredContent as {
        ok: boolean;
        cart: { item_count: number; subtotal: number };
      };
      assert.equal(addData.cart.item_count, 2);
      assert.equal(addData.cart.subtotal, dishD0001.price * 2);

      // 4. view_cart
      const viewRes = await client.callTool({
        name: 'view_cart',
        arguments: {},
      });
      assert.notEqual(viewRes.isError, true);
      const viewData = viewRes.structuredContent as {
        ok: boolean;
        cart: { restaurant_id: string; item_count: number };
      };
      assert.equal(viewData.cart.restaurant_id, 'R001');
      assert.equal(viewData.cart.item_count, 2);

      // 5. preview_order
      const previewRes = await client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      assert.notEqual(previewRes.isError, true);
      const previewData = previewRes.structuredContent as {
        ok: boolean;
        confirmationId: string;
        preview: { total: number; expires_at: string };
      };
      assert.ok(previewData.confirmationId.startsWith('CNF-'));
      assert.ok(previewData.preview.total > dishD0001.price * 2);

      // 6. Reject invalid confirmationId
      const badPlaceRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: 'CNF-invalid' },
      });
      assert.equal(badPlaceRes.isError, true);
      assert.equal((badPlaceRes.structuredContent as { ok: boolean }).ok, false);

      // 7. Place order with valid confirmationId
      const placeRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: previewData.confirmationId },
      });
      assert.notEqual(placeRes.isError, true);
      const placeData = placeRes.structuredContent as {
        ok: boolean;
        orderId: string;
        order: { status: string; can_cancel: boolean };
      };
      assert.ok(placeData.orderId.startsWith('ORD-'));
      assert.equal(placeData.order.status, 'PLACED');
      assert.equal(placeData.order.can_cancel, true);

      // Cart should now be empty
      const emptyCartRes = await client.callTool({
        name: 'view_cart',
        arguments: {},
      });
      assert.equal(
        (emptyCartRes.structuredContent as { cart: { item_count: number } }).cart.item_count,
        0
      );

      // Duplicate placement must fail
      const dupPlaceRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId: previewData.confirmationId },
      });
      assert.equal(dupPlaceRes.isError, true);

      // 8. track_order
      const trackRes = await client.callTool({
        name: 'track_order',
        arguments: { orderId: placeData.orderId },
      });
      assert.notEqual(trackRes.isError, true);
      assert.equal(
        (trackRes.structuredContent as { order: { status: string } }).order.status,
        'PLACED'
      );

      // 9. cancel_order
      const cancelRes = await client.callTool({
        name: 'cancel_order',
        arguments: { orderId: placeData.orderId },
      });
      assert.notEqual(cancelRes.isError, true);
      assert.equal(
        (cancelRes.structuredContent as { order: { status: string } }).order.status,
        'CANCELLED'
      );
    } finally {
      await transport.terminateSession();
      await client.close();
    }
  });

  it('strictly isolates MCP sessions, carts, confirmations, and orders between two users', async () => {
    const userA = await createUserSession('Bengaluru', 'veg');
    const userB = await createUserSession('Mumbai', 'nonveg');

    const connA = await connectMcpClient(userA.token);
    const connB = await connectMcpClient(userB.token);

    try {
      assert.notEqual(connA.transport.sessionId, connB.transport.sessionId);

      // User B tries to hijack User A's MCP session ID -> HTTP 403
      const hijackRes = await fetch(mcpUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userB.token}`,
          'Mcp-Session-Id': connA.transport.sessionId!,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 99,
          method: 'tools/list',
          params: {},
        }),
      });
      assert.equal(hijackRes.status, 403);

      // User A adds item and creates preview
      await connA.client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1 },
      });
      const prevA = await connA.client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      const cnfA = (prevA.structuredContent as { confirmationId: string }).confirmationId;

      // User B's cart must still be empty
      const cartB = await connB.client.callTool({
        name: 'view_cart',
        arguments: {},
      });
      assert.equal(
        (cartB.structuredContent as { cart: { item_count: number } }).cart.item_count,
        0
      );

      // User B cannot place an order using User A's confirmationId
      const stealPlace = await connB.client.callTool({
        name: 'place_order',
        arguments: { confirmationId: cnfA },
      });
      assert.equal(stealPlace.isError, true);

      // User A places the order
      const placedA = await connA.client.callTool({
        name: 'place_order',
        arguments: { confirmationId: cnfA },
      });
      const orderAId = (placedA.structuredContent as { orderId: string }).orderId;

      // User B cannot track or cancel User A's order
      const trackSteal = await connB.client.callTool({
        name: 'track_order',
        arguments: { orderId: orderAId },
      });
      assert.equal(trackSteal.isError, true);

      const cancelSteal = await connB.client.callTool({
        name: 'cancel_order',
        arguments: { orderId: orderAId },
      });
      assert.equal(cancelSteal.isError, true);
    } finally {
      await connA.transport.terminateSession();
      await connA.client.close();
      await connB.transport.terminateSession();
      await connB.client.close();
    }
  });

  it('terminates MCP session on DELETE /mcp and rejects reuse with HTTP 404', async () => {
    const user = await createUserSession();
    const { client, transport } = await connectMcpClient(user.token);
    const oldSessionId = transport.sessionId!;

    await transport.terminateSession();
    await client.close();

    const reuseRes = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${user.token}`,
        'Mcp-Session-Id': oldSessionId,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: {},
      }),
    });
    assert.equal(reuseRes.status, 404);
  });

  it('rejects place_order if cart changes after preview_order', async () => {
    const user = await createUserSession('Bengaluru', 'nonveg');
    const { client, transport } = await connectMcpClient(user.token);

    try {
      await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0001', quantity: 1 },
      });
      const previewRes = await client.callTool({
        name: 'preview_order',
        arguments: {},
      });
      const confirmationId = (previewRes.structuredContent as { confirmationId: string })
        .confirmationId;

      // Modify cart after preview
      await client.callTool({
        name: 'add_to_cart',
        arguments: { dishId: 'D0002', quantity: 1 },
      });

      const placeRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmationId },
      });
      assert.equal(placeRes.isError, true);
      assert.equal(
        (placeRes.structuredContent as { error: string }).error,
        'Cart changed'
      );
    } finally {
      await transport.terminateSession();
      await client.close();
    }
  });
});
