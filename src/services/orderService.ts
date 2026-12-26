import crypto from 'crypto';
import { env } from '../config/env';
import {
  LocationCoords,
  Order,
  OrderPreview,
  OrderStatus,
} from '../types/commerce.types';
import { CommerceError, roundMoney } from '../utils/errors';
import { getUserById } from './authService';
import { addToCart, clearCart, computeCartSignature, viewCart } from './cartService';
import { getDishById, getRestaurantById } from './datasetService';
import { calculateEta } from './etaService';
import { recordUserLastOrder } from './genieService';
import { loadOrderStore, saveOrderStore } from './orderStore';
import {
  assertCartAllowedForUser,
  assertDishAllowedForUser,
} from './safetyGuardrails';

interface StoredPreview extends OrderPreview {
  user_id: string;
  cart_signature: string;
  used: boolean;
  high_value_used: boolean;
}

const previewsById = new Map<string, StoredPreview>();
const previewsByHighValueId = new Map<string, StoredPreview>();
const ordersById = new Map<string, Order>();
const timersByOrderId = new Map<string, NodeJS.Timeout>();

// Explicit strict state-machine transition rules.
// Terminal states (DELIVERED, CANCELLED) cannot transition further.
const ALLOWED_NEXT_STATUS: Readonly<Partial<Record<OrderStatus, OrderStatus>>> = {
  PLACED: 'ACCEPTED',
  ACCEPTED: 'PREPARING',
  PREPARING: 'OUT_FOR_DELIVERY',
  OUT_FOR_DELIVERY: 'DELIVERED',
};

// Statuses before OUT_FOR_DELIVERY can be cancelled.
const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
]);

function getStageDelayMs(nextStatus: OrderStatus): number {
  switch (nextStatus) {
    case 'ACCEPTED':
      return env.orderStageDelaysMs.ACCEPTED;
    case 'PREPARING':
      return env.orderStageDelaysMs.PREPARING;
    case 'OUT_FOR_DELIVERY':
      return env.orderStageDelaysMs.OUT_FOR_DELIVERY;
    case 'DELIVERED':
      return env.orderStageDelaysMs.DELIVERED;
    default:
      return env.orderStepMs;
  }
}

/**
 * Normalize legacy persisted 'CONFIRMED' status records to the spec's 'ACCEPTED'.
 */
function normalizeLegacyOrderStatus(order: Order): boolean {
  let changed = false;
  if ((order.status as string) === 'CONFIRMED') {
    order.status = 'ACCEPTED';
    changed = true;
  }
  if (Array.isArray(order.status_history)) {
    for (const entry of order.status_history) {
      if ((entry.status as string) === 'CONFIRMED') {
        entry.status = 'ACCEPTED';
        changed = true;
      }
    }
  }
  const shouldCancel = CANCELLABLE_STATUSES.has(order.status);
  if (order.can_cancel !== shouldCancel) {
    order.can_cancel = shouldCancel;
    changed = true;
  }
  return changed;
}

/**
 * Catches up any overdue automatic transitions based on elapsed wall-clock time
 * since the last status update (keeps progression accurate across restarts and
 * completely independent of frontend timers).
 */
function syncOrderProgression(order: Order, persistChanges = true): boolean {
  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    clearOrderTimer(order.order_id);
    return false;
  }

  let changed = false;
  const nowMs = Date.now();
  let lastTimestampMs = Date.parse(order.updated_at);
  if (!Number.isFinite(lastTimestampMs)) {
    lastTimestampMs = nowMs;
  }

  while (true) {
    const nextStatus: OrderStatus | undefined = ALLOWED_NEXT_STATUS[order.status];
    if (!nextStatus) break;
    // Duplicate-transition safeguard
    if (order.status_history.some((entry) => entry.status === nextStatus)) {
      break;
    }

    const delayMs = getStageDelayMs(nextStatus);
    const dueAtMs = lastTimestampMs + delayMs;
    if (nowMs < dueAtMs) {
      break;
    }

    const stepIso = new Date(dueAtMs).toISOString();
    order.status = nextStatus;
    order.updated_at = stepIso;
    order.can_cancel = CANCELLABLE_STATUSES.has(nextStatus);
    order.status_history.push({ status: nextStatus, timestamp: stepIso });
    lastTimestampMs = dueAtMs;
    changed = true;
  }

  if (changed && persistChanges && shouldPersistOrder(order.user_id)) {
    persistOrders();
  }

  return changed;
}

function hydrateOrders(): void {
  stopAllOrderTimers();
  ordersById.clear();
  const data = loadOrderStore();
  let needsSave = false;

  for (const [id, order] of Object.entries(data.orders)) {
    if (order && typeof order === 'object') {
      if (normalizeLegacyOrderStatus(order)) {
        needsSave = true;
      }
      ordersById.set(id, order);
      if (syncOrderProgression(order, false)) {
        needsSave = true;
      }
    }
  }

  if (needsSave) {
    persistOrders();
  }

  // Resume automatic timers for any active persisted orders after restart.
  for (const order of ordersById.values()) {
    if (order.status !== 'CANCELLED' && order.status !== 'DELIVERED') {
      scheduleNextStatus(order.order_id);
    }
  }
}

function shouldPersistOrder(userId: string): boolean {
  if (process.env.ORDER_STORE_PATH?.trim()) return true;
  const user = getUserById(userId);
  return Boolean(user?.email);
}

function persistOrders(): void {
  const orders: Record<string, Order> = {};
  for (const [id, order] of ordersById.entries()) {
    if (shouldPersistOrder(order.user_id)) {
      orders[id] = cloneOrder(order);
    }
  }
  saveOrderStore({ version: 1, orders });
}

hydrateOrders();

export function reloadOrdersFromStore(): void {
  hydrateOrders();
}

export function listOrdersByUser(userId: string): Order[] {
  const list: Order[] = [];
  for (const order of ordersById.values()) {
    if (order.user_id === userId) {
      syncOrderProgression(order);
      list.push(cloneOrder(order));
    }
  }
  return list.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function registerExternalOrder(order: Order): Order {
  ordersById.set(order.order_id, cloneOrder(order));
  if (shouldPersistOrder(order.user_id)) {
    persistOrders();
  }
  const owner = getUserById(order.user_id);
  if (owner) {
    recordUserLastOrder(owner, order);
  }
  scheduleNextStatus(order.order_id);
  return cloneOrder(order);
}

function cloneOrder(order: Order): Order {
  return {
    ...order,
    restaurant: { ...order.restaurant },
    items: order.items.map((item) => ({ ...item })),
    eta: { ...order.eta },
    status_history: order.status_history.map((entry) => ({ ...entry })),
  };
}

function clearOrderTimer(orderId: string): void {
  const existing = timersByOrderId.get(orderId);
  if (existing) {
    clearTimeout(existing);
    timersByOrderId.delete(orderId);
  }
}

function scheduleNextStatus(orderId: string): void {
  clearOrderTimer(orderId);
  const order = ordersById.get(orderId);
  if (!order || order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    return;
  }

  const nextStatus = ALLOWED_NEXT_STATUS[order.status];
  if (!nextStatus) return;

  const delayMs = getStageDelayMs(nextStatus);
  const lastMs = Date.parse(order.updated_at);
  const elapsedMs = Number.isFinite(lastMs) ? Math.max(0, Date.now() - lastMs) : 0;
  const remainingMs = Math.max(0, delayMs - elapsedMs);

  const timer = setTimeout(() => {
    advanceOrderStatus(orderId);
  }, remainingMs);

  // Do not keep Node alive solely for background simulation timers.
  timer.unref();
  timersByOrderId.set(orderId, timer);
}

/**
 * Strictly validates and applies a single lifecycle transition.
 * Throws CommerceError(409) for invalid, backwards, terminal, or duplicate transitions.
 */
export function transitionOrderStatus(orderId: string, targetStatus: OrderStatus): Order {
  const order = ordersById.get(orderId);
  if (!order) {
    throw new CommerceError(404, 'Order not found', `No order found with id "${orderId}".`);
  }

  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    throw new CommerceError(
      409,
      'Invalid status transition',
      `Order "${orderId}" is already in terminal status "${order.status}".`
    );
  }

  const allowedNext = ALLOWED_NEXT_STATUS[order.status];
  if (targetStatus !== allowedNext) {
    throw new CommerceError(
      409,
      'Invalid status transition',
      `Cannot transition order "${orderId}" from "${order.status}" to "${targetStatus}".`
    );
  }

  if (order.status_history.some((entry) => entry.status === targetStatus)) {
    throw new CommerceError(
      409,
      'Duplicate status transition',
      `Order "${orderId}" has already reached status "${targetStatus}".`
    );
  }

  const now = new Date().toISOString();
  order.status = targetStatus;
  order.updated_at = now;
  order.can_cancel = CANCELLABLE_STATUSES.has(targetStatus);
  order.status_history.push({ status: targetStatus, timestamp: now });
  if (shouldPersistOrder(order.user_id)) {
    persistOrders();
  }

  if (targetStatus === 'DELIVERED') {
    clearOrderTimer(orderId);
  } else {
    scheduleNextStatus(orderId);
  }

  return cloneOrder(order);
}

// Advances an order one step forward along PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED.
export function advanceOrderStatus(orderId: string): Order | undefined {
  const order = ordersById.get(orderId);
  if (!order || order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    clearOrderTimer(orderId);
    return order ? cloneOrder(order) : undefined;
  }

  const nextStatus = ALLOWED_NEXT_STATUS[order.status];
  if (!nextStatus || order.status_history.some((entry) => entry.status === nextStatus)) {
    clearOrderTimer(orderId);
    return cloneOrder(order);
  }

  return transitionOrderStatus(orderId, nextStatus);
}

export function stopAllOrderTimers(): void {
  for (const timer of timersByOrderId.values()) {
    clearTimeout(timer);
  }
  timersByOrderId.clear();
}

export interface PreviewOrderOptions {
  userLocation?: LocationCoords;
  ttlMs?: number;
}

export function previewOrder(
  userId: string,
  options?: PreviewOrderOptions
): OrderPreview {
  const cart = viewCart(userId);
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError(
      400,
      'Empty cart',
      'Cannot preview an order with an empty cart. Add at least one dish first.'
    );
  }

  const restaurant = getRestaurantById(cart.restaurant_id);
  if (!restaurant) {
    throw new CommerceError(
      404,
      'Restaurant not found',
      `Restaurant "${cart.restaurant_id}" no longer exists in the dataset.`
    );
  }

  // Re-validate every cart item against the authenticated user's diet and allergen profile.
  const user = getUserById(userId);
  if (!user) {
    throw new CommerceError(401, 'Unauthorized', 'Authenticated user profile not found.');
  }
  assertCartAllowedForUser(cart.items, user);

  // Kitchen prep time is driven by the slowest dish in the cart.
  const prepMinutes = Math.max(...cart.items.map((item) => item.prep_minutes));
  const eta = calculateEta(restaurant, prepMinutes, options?.userLocation);

  // Always compute totals on the backend from dataset prices.
  const subtotal = roundMoney(cart.subtotal);
  const deliveryFee = roundMoney(env.deliveryFee);
  const taxRate = env.taxRate;
  const taxes = roundMoney(subtotal * taxRate);
  const total = roundMoney(subtotal + deliveryFee + taxes);

  const now = Date.now();
  const ttlMs = options?.ttlMs ?? env.previewTtlMs;
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlMs).toISOString();
  const confirmationId = `CNF-${crypto.randomUUID()}`;

  const highValueThreshold = env.highValueConfirmThreshold;
  const requiresHighValue = total > highValueThreshold;
  const highValueConfirmationId = requiresHighValue
    ? `HVC-${crypto.randomUUID()}`
    : undefined;
  const highValueExpiresAt = requiresHighValue ? expiresAt : undefined;

  const preview: OrderPreview = {
    confirmation_id: confirmationId,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.is_open,
    },
    items: cart.items.map((item) => ({ ...item })),
    subtotal,
    delivery_fee: deliveryFee,
    tax_rate: taxRate,
    taxes,
    total,
    eta,
    requires_high_value_confirmation: requiresHighValue,
    high_value_threshold: highValueThreshold,
    ...(highValueConfirmationId
      ? {
          high_value_confirmation_id: highValueConfirmationId,
          high_value_expires_at: highValueExpiresAt,
        }
      : {}),
    created_at: createdAt,
    expires_at: expiresAt,
  };

  const storedPreview: StoredPreview = {
    ...preview,
    user_id: userId,
    cart_signature: computeCartSignature(cart),
    used: false,
    high_value_used: false,
  };

  previewsById.set(confirmationId, storedPreview);
  if (highValueConfirmationId) {
    previewsByHighValueId.set(highValueConfirmationId, storedPreview);
  }

  return preview;
}

export function placeOrder(
  userId: string,
  confirmationId: string,
  highValueConfirmationId?: string
): Order {
  const cleanId = typeof confirmationId === 'string' ? confirmationId.trim() : '';
  if (!cleanId) {
    throw new CommerceError(
      400,
      'Invalid confirmation ID',
      'confirmationId must be a non-empty string.'
    );
  }

  const preview = previewsById.get(cleanId);
  if (!preview) {
    throw new CommerceError(
      404,
      'Confirmation not found',
      `No order preview found for confirmationId "${cleanId}".`
    );
  }

  if (preview.user_id !== userId) {
    throw new CommerceError(
      403,
      'Forbidden',
      'This confirmation ID does not belong to the authenticated user.'
    );
  }

  if (preview.used) {
    throw new CommerceError(
      409,
      'Duplicate order',
      'This confirmation ID has already been used to place an order.'
    );
  }

  if (Date.now() > Date.parse(preview.expires_at)) {
    throw new CommerceError(
      410,
      'Preview expired',
      'This order preview has expired. Please create a new preview before placing the order.'
    );
  }

  // Ensure cart was not modified after the preview was created.
  const currentCart = viewCart(userId);
  const currentSignature = computeCartSignature(currentCart);
  if (currentSignature !== preview.cart_signature) {
    throw new CommerceError(
      409,
      'Cart changed',
      'Your cart has changed since this preview was created. Please preview your order again.'
    );
  }

  // Re-validate diet and allergen rules against live profile and dataset at order placement.
  const user = getUserById(userId);
  if (!user) {
    throw new CommerceError(401, 'Unauthorized', 'Authenticated user profile not found.');
  }
  assertCartAllowedForUser(currentCart.items, user);

  // Enforce ₹2,000 high-value additional confirmation rule on backend-calculated total.
  if (preview.requires_high_value_confirmation) {
    const cleanHvc =
      typeof highValueConfirmationId === 'string'
        ? highValueConfirmationId.trim()
        : '';

    if (!cleanHvc) {
      throw new CommerceError(
        409,
        'High-value confirmation required',
        `This order total (₹${preview.total}) exceeds ₹${preview.high_value_threshold}. Provide "highValueConfirmationId" from the order preview to confirm.`
      );
    }

    const ownerPreview = previewsByHighValueId.get(cleanHvc);
    if (ownerPreview && ownerPreview.user_id !== userId) {
      throw new CommerceError(
        403,
        'Forbidden',
        'This high-value confirmation ID does not belong to the authenticated user.'
      );
    }

    if (cleanHvc !== preview.high_value_confirmation_id) {
      throw new CommerceError(
        400,
        'Invalid high-value confirmation',
        'The provided highValueConfirmationId does not match this order preview.'
      );
    }

    if (preview.high_value_used) {
      throw new CommerceError(
        409,
        'Duplicate order',
        'This high-value confirmation ID has already been used.'
      );
    }

    if (
      !preview.high_value_expires_at ||
      Date.now() > Date.parse(preview.high_value_expires_at)
    ) {
      throw new CommerceError(
        410,
        'High-value confirmation expired',
        'This high-value confirmation has expired. Please create a new order preview.'
      );
    }
  }

  // Enforce closed-restaurant rule against live dataset state.
  const restaurant = getRestaurantById(preview.restaurant.id);
  if (!restaurant) {
    throw new CommerceError(
      404,
      'Restaurant not found',
      `Restaurant "${preview.restaurant.id}" could not be found.`
    );
  }
  if (!restaurant.is_open) {
    throw new CommerceError(
      409,
      'Restaurant closed',
      `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`
    );
  }

  const now = new Date().toISOString();
  const order: Order = {
    order_id: `ORD-${crypto.randomUUID()}`,
    user_id: userId,
    confirmation_id: preview.confirmation_id,
    restaurant: { ...preview.restaurant },
    items: preview.items.map((item) => ({ ...item })),
    subtotal: preview.subtotal,
    delivery_fee: preview.delivery_fee,
    tax_rate: preview.tax_rate,
    taxes: preview.taxes,
    total: preview.total,
    eta: { ...preview.eta },
    status: 'PLACED',
    can_cancel: true,
    status_history: [{ status: 'PLACED', timestamp: now }],
    created_at: now,
    updated_at: now,
  };

  preview.used = true;
  if (preview.requires_high_value_confirmation) {
    preview.high_value_used = true;
  }
  ordersById.set(order.order_id, order);
  if (shouldPersistOrder(userId)) {
    persistOrders();
  }
  recordUserLastOrder(user, order);

  // Clear cart only after order creation succeeds.
  clearCart(userId);

  // Begin automatic status progression simulation.
  scheduleNextStatus(order.order_id);

  return cloneOrder(order);
}

export function trackOrder(userId: string, orderId: string): Order {
  const cleanId = typeof orderId === 'string' ? orderId.trim() : '';
  if (!cleanId) {
    throw new CommerceError(400, 'Invalid order ID', 'orderId must be a non-empty string.');
  }

  const order = ordersById.get(cleanId);
  if (!order) {
    throw new CommerceError(404, 'Order not found', `No order found with id "${cleanId}".`);
  }

  if (order.user_id !== userId) {
    throw new CommerceError(
      403,
      'Forbidden',
      'You do not have permission to view this order.'
    );
  }

  syncOrderProgression(order);
  if (order.status !== 'CANCELLED' && order.status !== 'DELIVERED' && !timersByOrderId.has(order.order_id)) {
    scheduleNextStatus(order.order_id);
  }

  return cloneOrder(order);
}

export function cancelOrder(userId: string, orderId: string): Order {
  const cleanId = typeof orderId === 'string' ? orderId.trim() : '';
  if (!cleanId) {
    throw new CommerceError(400, 'Invalid order ID', 'orderId must be a non-empty string.');
  }

  const order = ordersById.get(cleanId);
  if (!order) {
    throw new CommerceError(404, 'Order not found', `No order found with id "${cleanId}".`);
  }

  if (order.user_id !== userId) {
    throw new CommerceError(
      403,
      'Forbidden',
      'You do not have permission to cancel this order.'
    );
  }

  if (order.status === 'CANCELLED') {
    throw new CommerceError(
      409,
      'Already cancelled',
      `Order "${cleanId}" is already cancelled.`
    );
  }

  if (!CANCELLABLE_STATUSES.has(order.status)) {
    throw new CommerceError(
      409,
      'Cancellation not allowed',
      `Order "${cleanId}" cannot be cancelled while its status is "${order.status}". Cancellation is only allowed before OUT_FOR_DELIVERY.`
    );
  }

  clearOrderTimer(order.order_id);
  const now = new Date().toISOString();
  order.status = 'CANCELLED';
  order.can_cancel = false;
  order.updated_at = now;
  order.cancelled_at = now;
  order.status_history.push({ status: 'CANCELLED', timestamp: now });
  if (shouldPersistOrder(order.user_id)) {
    persistOrders();
  }

  return cloneOrder(order);
}

export interface ReorderAddedItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  previous_unit_price: number;
  price_changed: boolean;
}

export interface ReorderSkippedItem {
  dish_id: string;
  name: string;
  quantity: number;
  reason: string;
}

export interface ReorderResult {
  order_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  };
  cart: ReturnType<typeof viewCart>;
  added_items: ReorderAddedItem[];
  skipped_items: ReorderSkippedItem[];
  price_changes: boolean;
}

/**
 * Re-adds items from a previous order back into the authenticated user's cart.
 * Always re-validates live dish availability, current prices, restaurant open status,
 * diet preference, and allergen restrictions. Never places an order automatically.
 */
export function reorderOrder(
  userId: string,
  orderId: string,
  options?: { replaceCart?: boolean }
): ReorderResult {
  const cleanId = typeof orderId === 'string' ? orderId.trim() : '';
  if (!cleanId) {
    throw new CommerceError(400, 'Invalid order ID', 'orderId must be a non-empty string.');
  }

  const order = ordersById.get(cleanId);
  if (!order) {
    throw new CommerceError(404, 'Order not found', `No order found with id "${cleanId}".`);
  }

  if (order.user_id !== userId) {
    throw new CommerceError(
      403,
      'Forbidden',
      'You do not have permission to reorder this order.'
    );
  }

  const user = getUserById(userId);
  if (!user) {
    throw new CommerceError(401, 'Unauthorized', 'Authenticated user profile not found.');
  }

  const restaurant = getRestaurantById(order.restaurant.id);
  if (!restaurant) {
    throw new CommerceError(
      404,
      'Restaurant unavailable',
      `${order.restaurant.name} is no longer available for ordering.`
    );
  }

  if (!restaurant.is_open) {
    throw new CommerceError(
      409,
      'Restaurant closed',
      `${restaurant.name} is currently closed and cannot accept new orders right now.`
    );
  }

  if (!order.items || order.items.length === 0) {
    throw new CommerceError(
      400,
      'Empty order',
      'This order has no items to reorder.'
    );
  }

  // Re-validate every previous item against live dataset & current user safety profile.
  const eligible: Array<{
    dishId: string;
    name: string;
    quantity: number;
    currentPrice: number;
    previousPrice: number;
  }> = [];
  const skippedItems: ReorderSkippedItem[] = [];

  for (const prevItem of order.items) {
    const liveDish = getDishById(prevItem.dish_id);
    if (!liveDish || liveDish.restaurant_id !== restaurant.id) {
      skippedItems.push({
        dish_id: prevItem.dish_id,
        name: prevItem.name,
        quantity: prevItem.quantity,
        reason: 'This dish is no longer available on the menu.',
      });
      continue;
    }

    try {
      assertDishAllowedForUser(liveDish, user);
    } catch (err) {
      const reason =
        err instanceof CommerceError
          ? err.message
          : 'This dish does not match your current diet or allergy preferences.';
      skippedItems.push({
        dish_id: liveDish.id,
        name: liveDish.name,
        quantity: prevItem.quantity,
        reason,
      });
      continue;
    }

    eligible.push({
      dishId: liveDish.id,
      name: liveDish.name,
      quantity: prevItem.quantity,
      currentPrice: liveDish.price,
      previousPrice: prevItem.unit_price,
    });
  }

  if (eligible.length === 0) {
    const summary = skippedItems
      .map((s) => `${s.name} (${s.reason})`)
      .join('; ');
    throw new CommerceError(
      422,
      'Cannot reorder items',
      `None of the items from this order can be added right now: ${summary}`
    );
  }

  // Enforce single-restaurant cart rule before mutating the cart.
  const currentCart = viewCart(userId);
  if (
    currentCart.items.length > 0 &&
    currentCart.restaurant_id &&
    currentCart.restaurant_id !== restaurant.id &&
    !options?.replaceCart
  ) {
    throw new CommerceError(
      409,
      'Restaurant mismatch',
      `Your cart already contains items from ${currentCart.restaurant?.name ?? 'another restaurant'}. Clear your cart to reorder from ${restaurant.name}.`
    );
  }

  if (options?.replaceCart) {
    clearCart(userId);
  }

  const addedItems: ReorderAddedItem[] = [];
  let updatedCart = viewCart(userId);
  let priceChanges = false;

  for (const item of eligible) {
    updatedCart = addToCart(userId, item.dishId, item.quantity);
    const changed = item.currentPrice !== item.previousPrice;
    if (changed) priceChanges = true;
    addedItems.push({
      dish_id: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.currentPrice,
      previous_unit_price: item.previousPrice,
      price_changed: changed,
    });
  }

  return {
    order_id: order.order_id,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.is_open,
    },
    cart: updatedCart,
    added_items: addedItems,
    skipped_items: skippedItems,
    price_changes: priceChanges,
  };
}
