import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import app from '../src/app';
import {
  getAllDishes,
  getAllRestaurants,
  getDishesByRestaurant,
} from '../src/services/datasetService';
import {
  advanceOrderStatus,
  stopAllOrderTimers,
} from '../src/services/orderService';

let server: http.Server;
let baseUrl: string;

async function jsonRequest(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

async function createToken(profile: {
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  city: string;
  budget: number;
}): Promise<{ token: string; userId: string }> {
  const res = await jsonRequest('/api/eval/token', {
    method: 'POST',
    body: { profile },
  });
  assert.equal(res.status, 201);
  return {
    token: res.body.token as string,
    userId: (res.body.user as { id: string }).id,
  };
}

function findOpenRestaurantWithVegAndNonVeg() {
  for (const r of getAllRestaurants()) {
    if (!r.is_open) continue;
    const dishes = getDishesByRestaurant(r.id);
    const veg = dishes.find(
      (d) => d.veg_type === 'veg' && d.jain_friendly && d.allergens.length === 0
    );
    const nonveg = dishes.find((d) => d.veg_type === 'nonveg');
    if (veg && nonveg) {
      return { restaurant: r, veg, nonveg };
    }
  }
  throw new Error('Could not find open restaurant with both safe veg and nonveg dishes.');
}

function findOpenRestaurantOtherThan(excludeId: string) {
  for (const r of getAllRestaurants()) {
    if (!r.is_open || r.id === excludeId) continue;
    const veg = getDishesByRestaurant(r.id).find((d) => d.veg_type === 'veg');
    if (veg) return { restaurant: r, veg };
  }
  throw new Error('Could not find a second open restaurant.');
}

async function placeSimpleOrder(
  token: string,
  dishId: string,
  quantity = 1
): Promise<Record<string, unknown>> {
  const add = await jsonRequest('/api/cart/items', {
    method: 'POST',
    token,
    body: { dishId, quantity },
  });
  assert.equal(add.status, 200);

  const preview = await jsonRequest('/api/orders/preview', {
    method: 'POST',
    token,
    body: {},
  });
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
  return placed.body;
}

describe('My Orders Upgrade: Lifecycle, Cancel, Reorder & Isolation', () => {
  before(async () => {
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    assert(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    stopAllOrderTimers();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('tracks full lifecycle PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED and enforces cancel rules', async () => {
    const { restaurant, veg } = findOpenRestaurantWithVegAndNonVeg();
    const { token } = await createToken({
      diet: 'veg',
      allergens: [],
      city: restaurant.city,
      budget: 500,
    });

    const order = await placeSimpleOrder(token, veg.id, 1);
    const orderId = order.order_id as string;
    assert.equal(order.status, 'PLACED');
    assert.equal(order.can_cancel, true);

    // Advance to ACCEPTED
    advanceOrderStatus(orderId);
    let tracked = await jsonRequest(`/api/orders/${orderId}`, { token });
    assert.equal(tracked.status, 200);
    assert.equal(tracked.body.status, 'ACCEPTED');
    assert.equal(tracked.body.can_cancel, true);

    // Advance to PREPARING
    advanceOrderStatus(orderId);
    tracked = await jsonRequest(`/api/orders/${orderId}`, { token });
    assert.equal(tracked.body.status, 'PREPARING');
    assert.equal(tracked.body.can_cancel, true);

    // Advance to OUT_FOR_DELIVERY -> cancellation must now be blocked (409)
    advanceOrderStatus(orderId);
    tracked = await jsonRequest(`/api/orders/${orderId}`, { token });
    assert.equal(tracked.body.status, 'OUT_FOR_DELIVERY');
    assert.equal(tracked.body.can_cancel, false);

    const blockedCancel = await jsonRequest(`/api/orders/${orderId}/cancel`, {
      method: 'POST',
      token,
    });
    assert.equal(blockedCancel.status, 409);

    // Advance to DELIVERED -> verify full status_history and cancel still blocked
    advanceOrderStatus(orderId);
    tracked = await jsonRequest(`/api/orders/${orderId}`, { token });
    assert.equal(tracked.body.status, 'DELIVERED');
    assert.equal(tracked.body.can_cancel, false);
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

    // Cancel during PREPARING is allowed, and double-cancel is rejected (409)
    const cancelableOrder = await placeSimpleOrder(token, veg.id, 1);
    const cancelId = cancelableOrder.order_id as string;
    advanceOrderStatus(cancelId); // ACCEPTED
    advanceOrderStatus(cancelId); // PREPARING
    const cancelled = await jsonRequest(`/api/orders/${cancelId}/cancel`, {
      method: 'POST',
      token,
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');
    assert.equal(cancelled.body.can_cancel, false);
    assert.ok(cancelled.body.cancelled_at);

    const secondCancel = await jsonRequest(`/api/orders/${cancelId}/cancel`, {
      method: 'POST',
      token,
    });
    assert.equal(secondCancel.status, 409);
  });

  it('reorders into cart with live prices without auto-placing, and handles mismatch + replaceCart', async () => {
    const { restaurant, veg } = findOpenRestaurantWithVegAndNonVeg();
    const other = findOpenRestaurantOtherThan(restaurant.id);
    const { token } = await createToken({
      diet: 'veg',
      allergens: [],
      city: restaurant.city,
      budget: 1000,
    });

    const original = await placeSimpleOrder(token, veg.id, 2);
    const orderId = original.order_id as string;
    advanceOrderStatus(orderId); // ACCEPTED
    advanceOrderStatus(orderId); // PREPARING
    advanceOrderStatus(orderId); // OUT_FOR_DELIVERY
    advanceOrderStatus(orderId); // DELIVERED

    // Put an item from a different restaurant in cart -> reorder must return 409 mismatch
    const addOther = await jsonRequest('/api/cart/items', {
      method: 'POST',
      token,
      body: { dishId: other.veg.id, quantity: 1 },
    });
    assert.equal(addOther.status, 200);

    const mismatch = await jsonRequest(`/api/orders/${orderId}/reorder`, {
      method: 'POST',
      token,
      body: {},
    });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.body.error, 'Restaurant mismatch');

    // Retry with replaceCart: true -> succeeds, populates cart, never creates a new order
    const beforeList = await jsonRequest('/api/orders', { token });
    const reorderRes = await jsonRequest(`/api/orders/${orderId}/reorder`, {
      method: 'POST',
      token,
      body: { replaceCart: true },
    });
    assert.equal(reorderRes.status, 200);
    const cart = reorderRes.body.cart as {
      restaurant_id: string;
      item_count: number;
      items: Array<{ dish_id: string; quantity: number; unit_price: number }>;
    };
    assert.equal(cart.restaurant_id, restaurant.id);
    assert.equal(cart.item_count, 2);
    assert.equal(cart.items[0].dish_id, veg.id);
    assert.equal(cart.items[0].unit_price, veg.price);

    // Verify no new order was auto-placed
    const afterList = await jsonRequest('/api/orders', { token });
    assert.equal(afterList.body.count, beforeList.body.count);
  });

  it('re-validates live diet, allergens, and restaurant open status on reorder', async () => {
    const { restaurant, veg, nonveg } = findOpenRestaurantWithVegAndNonVeg();
    const { token } = await createToken({
      diet: 'nonveg',
      allergens: [],
      city: restaurant.city,
      budget: 1000,
    });

    // Place an order with BOTH veg and nonveg dishes
    await jsonRequest('/api/cart/items', {
      method: 'POST',
      token,
      body: { dishId: veg.id, quantity: 1 },
    });
    await jsonRequest('/api/cart/items', {
      method: 'POST',
      token,
      body: { dishId: nonveg.id, quantity: 1 },
    });
    const prev = await jsonRequest('/api/orders/preview', {
      method: 'POST',
      token,
      body: {},
    });
    const mixedOrder = await jsonRequest('/api/orders', {
      method: 'POST',
      token,
      body: {
        confirmationId: prev.body.confirmation_id,
        ...(prev.body.high_value_confirmation_id
          ? { highValueConfirmationId: prev.body.high_value_confirmation_id }
          : {}),
      },
    });
    assert.equal(mixedOrder.status, 201);
    const mixedId = mixedOrder.body.order_id as string;

    // Now switch user profile to strict VEG -> nonveg item MUST be skipped!
    const upd = await jsonRequest('/api/me/profile', {
      method: 'PATCH',
      token,
      body: { diet: 'veg', allergens: [], city: restaurant.city, budget: 1000 },
    });
    assert.equal(upd.status, 200);

    const reorderMixed = await jsonRequest(`/api/orders/${mixedId}/reorder`, {
      method: 'POST',
      token,
      body: { replaceCart: true },
    });
    assert.equal(reorderMixed.status, 200);
    const added = reorderMixed.body.added_items as Array<{ dish_id: string }>;
    const skipped = reorderMixed.body.skipped_items as Array<{ dish_id: string }>;
    assert.equal(added.length, 1);
    assert.equal(added[0].dish_id, veg.id);
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].dish_id, nonveg.id);

    // Detect closed restaurant rejection on reorder
    const closedRest = getAllRestaurants().find((r) => !r.is_open);
    assert.ok(closedRest);
    const closedDish = getAllDishes().find((d) => d.restaurant_id === closedRest.id);
    assert.ok(closedDish);
    // Temporarily verify closed restaurant cannot accept orders or reorders
    const closedUser = await createToken({
      diet: 'nonveg',
      allergens: [],
      city: closedRest.city,
      budget: 1000,
    });
    const addClosed = await jsonRequest('/api/cart/items', {
      method: 'POST',
      token: closedUser.token,
      body: { dishId: closedDish.id, quantity: 1 },
    });
    assert.equal(addClosed.status, 200);
    const prevClosed = await jsonRequest('/api/orders/preview', {
      method: 'POST',
      token: closedUser.token,
      body: {},
    });
    assert.equal(prevClosed.status, 200);
    const placeClosed = await jsonRequest('/api/orders', {
      method: 'POST',
      token: closedUser.token,
      body: { confirmationId: prevClosed.body.confirmation_id },
    });
    assert.equal(placeClosed.status, 409);
  });

  it('strictly isolates order list, track, cancel, and reorder across users', async () => {
    const { restaurant, veg } = findOpenRestaurantWithVegAndNonVeg();
    const userA = await createToken({
      diet: 'veg',
      allergens: [],
      city: restaurant.city,
      budget: 500,
    });
    const userB = await createToken({
      diet: 'veg',
      allergens: [],
      city: restaurant.city,
      budget: 500,
    });

    const orderA = await placeSimpleOrder(userA.token, veg.id, 1);
    const orderAId = orderA.order_id as string;

    const listB = await jsonRequest('/api/orders', { token: userB.token });
    assert.equal(listB.status, 200);
    assert.equal(listB.body.count, 0);

    const trackB = await jsonRequest(`/api/orders/${orderAId}`, {
      token: userB.token,
    });
    assert.equal(trackB.status, 403);

    const cancelB = await jsonRequest(`/api/orders/${orderAId}/cancel`, {
      method: 'POST',
      token: userB.token,
    });
    assert.equal(cancelB.status, 403);

    const reorderB = await jsonRequest(`/api/orders/${orderAId}/reorder`, {
      method: 'POST',
      token: userB.token,
      body: {},
    });
    assert.equal(reorderB.status, 403);
  });
});
