import crypto from 'crypto';
import { Cart, CartItem } from '../types/commerce.types';
import { CommerceError, roundMoney } from '../utils/errors';
import { getUserById } from './authService';
import { getDishById, getRestaurantById } from './datasetService';
import { assertDishAllowedForUser } from './safetyGuardrails';

const MAX_ITEM_QUANTITY = 100;

interface StoredCart {
  items: Map<string, number>;
  updatedAt: string;
}

// Isolated strictly by authenticated user.id.
// Only dish IDs and quantities are stored here — prices are always read live from the dataset.
const cartsByUserId = new Map<string, StoredCart>();

function getOrCreateStoredCart(userId: string): StoredCart {
  let stored = cartsByUserId.get(userId);
  if (!stored) {
    stored = {
      items: new Map<string, number>(),
      updatedAt: new Date().toISOString(),
    };
    cartsByUserId.set(userId, stored);
  }
  return stored;
}

function validateQuantity(quantity: unknown): number {
  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_ITEM_QUANTITY
  ) {
    throw new CommerceError(
      400,
      'Invalid quantity',
      `Quantity must be a whole number between 1 and ${MAX_ITEM_QUANTITY}.`
    );
  }
  return quantity;
}

function buildCartSnapshot(userId: string, stored: StoredCart): Cart {
  const items: CartItem[] = [];
  let restaurantId: string | null = null;
  let subtotal = 0;
  let itemCount = 0;

  for (const [dishId, quantity] of stored.items.entries()) {
    const dish = getDishById(dishId);
    if (!dish) {
      continue;
    }

    if (restaurantId === null) {
      restaurantId = dish.restaurant_id;
    }

    const lineTotal = roundMoney(dish.price * quantity);
    subtotal = roundMoney(subtotal + lineTotal);
    itemCount += quantity;

    items.push({
      dish_id: dish.id,
      restaurant_id: dish.restaurant_id,
      name: dish.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      unit_price: dish.price,
      quantity,
      line_total: lineTotal,
      prep_minutes: dish.prep_minutes,
    });
  }

  const restaurant = restaurantId ? getRestaurantById(restaurantId) : undefined;

  return {
    user_id: userId,
    restaurant_id: restaurantId,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          is_open: restaurant.is_open,
        }
      : null,
    items,
    item_count: itemCount,
    subtotal,
    updated_at: stored.updatedAt,
  };
}

export function viewCart(userId: string): Cart {
  const stored = cartsByUserId.get(userId);
  if (!stored) {
    return {
      user_id: userId,
      restaurant_id: null,
      restaurant: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      updated_at: new Date().toISOString(),
    };
  }
  return buildCartSnapshot(userId, stored);
}

export function addToCart(userId: string, dishId: string, quantity: unknown): Cart {
  const cleanDishId = typeof dishId === 'string' ? dishId.trim() : '';
  if (!cleanDishId) {
    throw new CommerceError(400, 'Invalid dish ID', 'dishId must be a non-empty string.');
  }

  const validQty = validateQuantity(quantity);
  const dish = getDishById(cleanDishId);
  if (!dish) {
    throw new CommerceError(404, 'Dish not found', `No dish found with id "${cleanDishId}".`);
  }

  // Centralized backend-enforced dietary & allergen guardrail (applies to REST, MCP, and Genie).
  const user = getUserById(userId);
  if (!user) {
    throw new CommerceError(401, 'Unauthorized', 'Authenticated user profile not found.');
  }
  assertDishAllowedForUser(dish, user);

  const stored = getOrCreateStoredCart(userId);

  // Prevent mixing dishes from different restaurants in one cart
  const existingFirstDishId = stored.items.keys().next().value;
  if (existingFirstDishId) {
    const existingDish = getDishById(existingFirstDishId);
    if (existingDish && existingDish.restaurant_id !== dish.restaurant_id) {
      const currentRestaurant = getRestaurantById(existingDish.restaurant_id);
      const nextRestaurant = getRestaurantById(dish.restaurant_id);
      throw new CommerceError(
        409,
        'Restaurant mismatch',
        `Your cart contains items from ${currentRestaurant?.name ?? existingDish.restaurant_id} (${existingDish.restaurant_id}). Clear your cart before adding dishes from ${nextRestaurant?.name ?? dish.restaurant_id} (${dish.restaurant_id}).`
      );
    }
  }

  const nextQty = (stored.items.get(dish.id) ?? 0) + validQty;
  if (nextQty > MAX_ITEM_QUANTITY) {
    throw new CommerceError(
      400,
      'Invalid quantity',
      `Total quantity for "${dish.name}" cannot exceed ${MAX_ITEM_QUANTITY}.`
    );
  }

  stored.items.set(dish.id, nextQty);
  stored.updatedAt = new Date().toISOString();
  return buildCartSnapshot(userId, stored);
}

export function updateCartItem(userId: string, dishId: string, quantity: unknown): Cart {
  const cleanDishId = typeof dishId === 'string' ? dishId.trim() : '';
  if (!cleanDishId) {
    throw new CommerceError(400, 'Invalid dish ID', 'dishId must be a non-empty string.');
  }

  const validQty = validateQuantity(quantity);
  const stored = cartsByUserId.get(userId);

  if (!stored || !stored.items.has(cleanDishId)) {
    throw new CommerceError(
      404,
      'Cart item not found',
      `Dish "${cleanDishId}" is not in your cart.`
    );
  }

  stored.items.set(cleanDishId, validQty);
  stored.updatedAt = new Date().toISOString();
  return buildCartSnapshot(userId, stored);
}

export function removeCartItem(userId: string, dishId: string): Cart {
  const cleanDishId = typeof dishId === 'string' ? dishId.trim() : '';
  if (!cleanDishId) {
    throw new CommerceError(400, 'Invalid dish ID', 'dishId must be a non-empty string.');
  }

  const stored = cartsByUserId.get(userId);
  if (!stored || !stored.items.has(cleanDishId)) {
    throw new CommerceError(
      404,
      'Cart item not found',
      `Dish "${cleanDishId}" is not in your cart.`
    );
  }

  stored.items.delete(cleanDishId);
  stored.updatedAt = new Date().toISOString();
  return buildCartSnapshot(userId, stored);
}

export function clearCart(userId: string): Cart {
  const stored = cartsByUserId.get(userId);
  if (stored) {
    stored.items.clear();
    stored.updatedAt = new Date().toISOString();
    return buildCartSnapshot(userId, stored);
  }
  return viewCart(userId);
}

// Deterministic fingerprint used to detect any cart change between preview and placeOrder.
export function computeCartSignature(cart: Cart): string {
  const canonical = {
    restaurant_id: cart.restaurant_id,
    items: [...cart.items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((item) => ({
        dish_id: item.dish_id,
        quantity: item.quantity,
        unit_price: item.unit_price,
      })),
  };

  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
