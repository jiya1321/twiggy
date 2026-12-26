import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app';
import { getAllRestaurants, getDishesByRestaurant, getDishById } from '../src/services/datasetService';
import { addToCart, clearCart } from '../src/services/cartService';
import {
  advanceOrderStatus,
  placeOrder,
  previewOrder,
  stopAllOrderTimers,
} from '../src/services/orderService';

let server: http.Server;
let baseUrl: string;

interface Session {
  token: string;
  userId: string;
}

async function createSession(
  overrides?: Partial<{ diet: string; allergens: string[]; city: string; budget: number }>
): Promise<Session> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile: {
        diet: overrides?.diet ?? 'nonveg',
        allergens: overrides?.allergens ?? [],
        city: overrides?.city ?? 'Bengaluru',
        budget: overrides?.budget ?? 1000,
      },
    }),
  });
  const body = (await res.json()) as { token: string; user: { id: string } };
  assert.equal(res.status, 201);
  return { token: body.token, userId: body.user.id };
}

async function api(
  method: string,
  path: string,
  options?: { token?: string; body?: unknown }
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

// Find real dataset IDs dynamically so tests never rely on fake data.
const allRestaurants = getAllRestaurants();
const openRestaurantA = allRestaurants.find((r) => r.is_open && r.id === 'R001')!;
const openRestaurantB = allRestaurants.find((r) => r.is_open && r.id !== openRestaurantA.id)!;
const closedRestaurant = allRestaurants.find((r) => !r.is_open)!;

const dishesA = getDishesByRestaurant(openRestaurantA.id);
const dishA1 = dishesA[0];
const dishA2 = dishesA[1];
const dishB1 = getDishesByRestaurant(openRestaurantB.id)[0];
const closedDish = getDishesByRestaurant(closedRestaurant.id)[0];

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error('Failed to obtain test server port');
      }
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
});

after(async () => {
  stopAllOrderTimers();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('M2: Restaurant Search, ETA, and Menu', () => {
  it('filters restaurants by city, cuisine, diet, maxPrice, minRating, and maxEta', async () => {
    const res = await api(
      'GET',
      '/api/restaurants/search?city=Bengaluru&diet=jain&maxPrice=400&minRating=4.0&maxEta=45'
    );
    assert.equal(res.status, 200);
    const restaurants = res.body.restaurants as Array<{
      city: string;
      rating: number;
      min_dish_price: number;
      matching_dish_count: number;
      eta: { total_minutes: number; travel_time_source: string };
    }>;

    assert.ok(restaurants.length > 0);
    for (const r of restaurants) {
      assert.equal(r.city, 'Bengaluru');
      assert.ok(r.rating >= 4.0);
      assert.ok(r.min_dish_price <= 400);
      assert.ok(r.matching_dish_count >= 1);
      assert.ok(r.eta.total_minutes <= 45);
      assert.equal(r.eta.travel_time_source, 'default');
    }
  });

  it('uses coordinate-based ETA when lat and lng are supplied', async () => {
    const res = await api(
      'GET',
      `/api/restaurants/search?city=Bengaluru&lat=${openRestaurantA.lat}&lng=${openRestaurantA.lng}`
    );
    assert.equal(res.status, 200);
    const restaurants = res.body.restaurants as Array<{
      id: string;
      eta: { travel_minutes: number; travel_time_source: string };
    }>;
    const match = restaurants.find((r) => r.id === openRestaurantA.id);
    assert.ok(match);
    assert.equal(match.eta.travel_time_source, 'coordinates');
    assert.ok(match.eta.travel_minutes >= 5);
  });

  it('rejects invalid search filters with HTTP 400', async () => {
    const badDiet = await api('GET', '/api/restaurants/search?diet=keto');
    assert.equal(badDiet.status, 400);

    const partialCoords = await api('GET', '/api/restaurants/search?lat=12.97');
    assert.equal(partialCoords.status, 400);

    const badRating = await api('GET', '/api/restaurants/search?minRating=9');
    assert.equal(badRating.status, 400);
  });

  it('returns menu dishes with all required fields', async () => {
    const res = await api('GET', `/api/restaurants/${openRestaurantA.id}/menu`);
    assert.equal(res.status, 200);
    const dishes = res.body.dishes as Array<Record<string, unknown>>;
    assert.equal(dishes.length, 25);

    const sample = dishes[0];
    for (const key of [
      'id',
      'name',
      'veg_type',
      'jain_friendly',
      'allergens',
      'spice_level',
      'price',
      'prep_minutes',
      'rating',
    ]) {
      assert.ok(key in sample, `Missing field ${key} in menu dish`);
    }
  });
});

describe('M2: Protected Routes & Cart Operations', () => {
  it('protects all cart and order routes with Bearer token authentication', async () => {
    const protectedCalls: Array<[string, string]> = [
      ['POST', '/api/cart/items'],
      ['GET', '/api/cart'],
      ['PATCH', `/api/cart/items/${dishA1.id}`],
      ['DELETE', `/api/cart/items/${dishA1.id}`],
      ['DELETE', '/api/cart'],
      ['POST', '/api/orders/preview'],
      ['POST', '/api/orders'],
      ['GET', '/api/orders/ORD-missing'],
      ['POST', '/api/orders/ORD-missing/cancel'],
    ];

    for (const [method, path] of protectedCalls) {
      const res = await api(method, path);
      assert.equal(res.status, 401, `${method} ${path} must return 401 without token`);
    }
  });

  it('supports full cart lifecycle and ignores client-supplied prices', async () => {
    const user = await createSession();
    const realPrice = getDishById(dishA1.id)!.price;

    // Add with a tampered client price — must be ignored!
    const added = await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishA1.id, quantity: 2, price: 1, unit_price: 1 },
    });
    assert.equal(added.status, 200);
    assert.equal(added.body.subtotal, realPrice * 2);

    const itemsAfterAdd = added.body.items as Array<{ unit_price: number; line_total: number }>;
    assert.equal(itemsAfterAdd[0].unit_price, realPrice);
    assert.equal(itemsAfterAdd[0].line_total, realPrice * 2);

    // Update quantity
    const updated = await api('PATCH', `/api/cart/items/${dishA1.id}`, {
      token: user.token,
      body: { quantity: 3 },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.subtotal, realPrice * 3);

    // View cart
    const viewed = await api('GET', '/api/cart', { token: user.token });
    assert.equal(viewed.status, 200);
    assert.equal(viewed.body.item_count, 3);

    // Remove item
    const removed = await api('DELETE', `/api/cart/items/${dishA1.id}`, {
      token: user.token,
    });
    assert.equal(removed.status, 200);
    assert.equal(removed.body.item_count, 0);
    assert.equal(removed.body.subtotal, 0);

    // Add again and clear cart
    await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishA1.id, quantity: 1 },
    });
    const cleared = await api('DELETE', '/api/cart', { token: user.token });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.item_count, 0);
    assert.equal(cleared.body.restaurant_id, null);
  });

  it('isolates carts completely between different users', async () => {
    const userA = await createSession();
    const userB = await createSession();

    await api('POST', '/api/cart/items', {
      token: userA.token,
      body: { dishId: dishA1.id, quantity: 2 },
    });
    await api('POST', '/api/cart/items', {
      token: userB.token,
      body: { dishId: dishB1.id, quantity: 1 },
    });

    const cartA = await api('GET', '/api/cart', { token: userA.token });
    const cartB = await api('GET', '/api/cart', { token: userB.token });

    assert.equal(cartA.body.restaurant_id, openRestaurantA.id);
    assert.equal(cartA.body.item_count, 2);
    assert.equal(cartB.body.restaurant_id, openRestaurantB.id);
    assert.equal(cartB.body.item_count, 1);
  });

  it('rejects invalid dish IDs, invalid quantities, and restaurant mismatches', async () => {
    const user = await createSession();

    const invalidDish = await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: 'D9999', quantity: 1 },
    });
    assert.equal(invalidDish.status, 404);

    for (const badQty of [0, -2, 1.5, '2', 101]) {
      const res = await api('POST', '/api/cart/items', {
        token: user.token,
        body: { dishId: dishA1.id, quantity: badQty },
      });
      assert.equal(res.status, 400, `Expected 400 for quantity ${String(badQty)}`);
    }

    // Add from restaurant A, then try adding from restaurant B -> 409 mismatch
    const addA = await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishA1.id, quantity: 1 },
    });
    assert.equal(addA.status, 200);

    const mismatch = await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishB1.id, quantity: 1 },
    });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.body.error, 'Restaurant mismatch');

    // After explicitly clearing, restaurant B is allowed
    await api('DELETE', '/api/cart', { token: user.token });
    const addB = await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishB1.id, quantity: 1 },
    });
    assert.equal(addB.status, 200);
    assert.equal(addB.body.restaurant_id, openRestaurantB.id);
  });
});

describe('M2: Order Preview, Placement, Lifecycle & Cancellation', () => {
  it('previews, places order, clears cart, and prevents duplicate confirmation use', async () => {
    const user = await createSession();
    const otherUser = await createSession();

    await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishA1.id, quantity: 2 },
    });

    const previewRes = await api('POST', '/api/orders/preview', {
      token: user.token,
      body: {},
    });
    assert.equal(previewRes.status, 200);
    const preview = previewRes.body as {
      confirmation_id: string;
      subtotal: number;
      delivery_fee: number;
      taxes: number;
      total: number;
      expires_at: string;
      eta: { total_minutes: number; travel_time_source: string };
    };
    assert.equal(preview.subtotal, dishA1.price * 2);
    assert.equal(
      preview.total,
      Math.round((preview.subtotal + preview.delivery_fee + preview.taxes) * 100) / 100
    );
    assert.ok(preview.confirmation_id.startsWith('CNF-'));
    assert.ok(Date.parse(preview.expires_at) > Date.now());
    assert.equal(preview.eta.travel_time_source, 'default');

    // Invalid confirmation ID -> 404
    const badCnf = await api('POST', '/api/orders', {
      token: user.token,
      body: { confirmationId: 'CNF-does-not-exist' },
    });
    assert.equal(badCnf.status, 404);

    // Another user cannot use this confirmation ID -> 403
    const stolenCnf = await api('POST', '/api/orders', {
      token: otherUser.token,
      body: { confirmationId: preview.confirmation_id },
    });
    assert.equal(stolenCnf.status, 403);

    // Place order succeeds -> 201 and clears cart
    const orderRes = await api('POST', '/api/orders', {
      token: user.token,
      body: { confirmationId: preview.confirmation_id },
    });
    assert.equal(orderRes.status, 201);
    const orderId = String(orderRes.body.order_id);
    assert.equal(orderRes.body.status, 'PLACED');
    assert.equal(orderRes.body.can_cancel, true);

    const cartAfterOrder = await api('GET', '/api/cart', { token: user.token });
    assert.equal(cartAfterOrder.body.item_count, 0);

    // Duplicate order placement with same confirmation ID -> 409
    const duplicate = await api('POST', '/api/orders', {
      token: user.token,
      body: { confirmationId: preview.confirmation_id },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error, 'Duplicate order');

    // Cross-user tracking & cancel isolation -> 403
    const otherTrack = await api('GET', `/api/orders/${orderId}`, {
      token: otherUser.token,
    });
    assert.equal(otherTrack.status, 403);
    const otherCancel = await api('POST', `/api/orders/${orderId}/cancel`, {
      token: otherUser.token,
    });
    assert.equal(otherCancel.status, 403);
  });

  it('rejects order placement when cart changes after preview', async () => {
    const user = await createSession();
    await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishA1.id, quantity: 1 },
    });

    const preview = await api('POST', '/api/orders/preview', { token: user.token });
    assert.equal(preview.status, 200);

    // Modify cart after preview
    await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: dishA2.id, quantity: 1 },
    });

    const placed = await api('POST', '/api/orders', {
      token: user.token,
      body: { confirmationId: preview.body.confirmation_id },
    });
    assert.equal(placed.status, 409);
    assert.equal(placed.body.error, 'Cart changed');
  });

  it('rejects expired order previews with HTTP 410', async () => {
    const user = await createSession();
    addToCart(user.userId, dishA1.id, 1);

    const expiredPreview = previewOrder(user.userId, { ttlMs: -1000 });
    assert.throws(
      () => placeOrder(user.userId, expiredPreview.confirmation_id),
      (err: unknown) => {
        const e = err as { statusCode?: number; errorCode?: string };
        return e.statusCode === 410 && e.errorCode === 'Preview expired';
      }
    );

    // Also confirm via HTTP route
    const httpAttempt = await api('POST', '/api/orders', {
      token: user.token,
      body: { confirmationId: expiredPreview.confirmation_id },
    });
    assert.equal(httpAttempt.status, 410);
    clearCart(user.userId);
  });

  it('rejects placing an order from a closed restaurant', async () => {
    const user = await createSession();
    await api('POST', '/api/cart/items', {
      token: user.token,
      body: { dishId: closedDish.id, quantity: 1 },
    });

    const preview = await api('POST', '/api/orders/preview', { token: user.token });
    assert.equal(preview.status, 200);

    const placed = await api('POST', '/api/orders', {
      token: user.token,
      body: { confirmationId: preview.body.confirmation_id },
    });
    assert.equal(placed.status, 409);
    assert.equal(placed.body.error, 'Restaurant closed');

    // Cart must NOT be cleared when order placement fails
    const cart = await api('GET', '/api/cart', { token: user.token });
    assert.equal(cart.body.item_count, 1);
  });

  it('enforces order lifecycle progression and cancellation rules', async () => {
    const user1 = await createSession();
    await api('POST', '/api/cart/items', {
      token: user1.token,
      body: { dishId: dishA1.id, quantity: 1 },
    });
    const prev1 = await api('POST', '/api/orders/preview', { token: user1.token });
    const placed1 = await api('POST', '/api/orders', {
      token: user1.token,
      body: { confirmationId: prev1.body.confirmation_id },
    });
    const order1Id = String(placed1.body.order_id);

    // Cancel while PREPARING is allowed
    advanceOrderStatus(order1Id); // ACCEPTED
    advanceOrderStatus(order1Id); // PREPARING
    const preparing = await api('GET', `/api/orders/${order1Id}`, { token: user1.token });
    assert.equal(preparing.body.status, 'PREPARING');
    assert.equal(preparing.body.can_cancel, true);

    const cancelled = await api('POST', `/api/orders/${order1Id}/cancel`, {
      token: user1.token,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');
    assert.equal(cancelled.body.can_cancel, false);

    // Cancelling again -> 409
    const cancelAgain = await api('POST', `/api/orders/${order1Id}/cancel`, {
      token: user1.token,
    });
    assert.equal(cancelAgain.status, 409);

    // Order 2 reaches OUT_FOR_DELIVERY -> cancellation must be rejected
    const user2 = await createSession();
    await api('POST', '/api/cart/items', {
      token: user2.token,
      body: { dishId: dishA1.id, quantity: 1 },
    });
    const prev2 = await api('POST', '/api/orders/preview', { token: user2.token });
    const placed2 = await api('POST', '/api/orders', {
      token: user2.token,
      body: { confirmationId: prev2.body.confirmation_id },
    });
    const order2Id = String(placed2.body.order_id);

    advanceOrderStatus(order2Id); // ACCEPTED
    advanceOrderStatus(order2Id); // PREPARING
    advanceOrderStatus(order2Id); // OUT_FOR_DELIVERY

    const outTrack = await api('GET', `/api/orders/${order2Id}`, { token: user2.token });
    assert.equal(outTrack.body.status, 'OUT_FOR_DELIVERY');
    assert.equal(outTrack.body.can_cancel, false);

    const lateCancel = await api('POST', `/api/orders/${order2Id}/cancel`, {
      token: user2.token,
    });
    assert.equal(lateCancel.status, 409);
    assert.equal(lateCancel.body.error, 'Cancellation not allowed');

    // Progress to DELIVERED
    const delivered = advanceOrderStatus(order2Id);
    assert.equal(delivered?.status, 'DELIVERED');
    assert.equal(delivered?.status_history.length, 5);
  });
});
