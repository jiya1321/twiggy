import crypto from 'crypto';
import { env } from '../config/env';
import { Order } from '../types/commerce.types';
import { GroupCartItem, GroupOrder } from '../types/groupOrder.types';
import { User } from '../types/user.types';
import { CommerceError, roundMoney } from '../utils/errors';
import { getUserById } from './authService';
import { getDishById, getRestaurantById } from './datasetService';
import { calculateEta } from './etaService';
import {
  loadGroupOrderStore,
  saveGroupOrderStore,
} from './groupOrderStore';
import { registerExternalOrder } from './orderService';
import { assertDishAllowedForUser } from './safetyGuardrails';

const INVITE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const groupsById = new Map<string, GroupOrder>();
const groupIdByInviteCode = new Map<string, string>();

function hydrateGroups(): void {
  groupsById.clear();
  groupIdByInviteCode.clear();
  const data = loadGroupOrderStore();
  for (const [id, group] of Object.entries(data.groups)) {
    if (!group || typeof group !== 'object') continue;
    groupsById.set(id, group);
    if (group.invite_code) {
      groupIdByInviteCode.set(group.invite_code.toUpperCase(), id);
    }
  }
}

function persistGroups(): void {
  const groups: Record<string, GroupOrder> = {};
  for (const [id, group] of groupsById.entries()) {
    groups[id] = group;
  }
  saveGroupOrderStore({ version: 1, groups });
}

hydrateGroups();

function generateInviteCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = 'GRP-';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += INVITE_CHARS[bytes[i] % INVITE_CHARS.length];
    }
    if (!groupIdByInviteCode.has(code)) {
      return code;
    }
  }
  return `GRP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

function recalcTotals(group: GroupOrder): void {
  const subtotal = roundMoney(
    group.items.reduce((sum, item) => sum + item.line_total, 0)
  );
  const deliveryFee = group.items.length > 0 ? roundMoney(env.deliveryFee) : 0;
  const taxRate = env.taxRate;
  const taxes = roundMoney(subtotal * taxRate);
  const total = roundMoney(subtotal + deliveryFee + taxes);

  group.subtotal = subtotal;
  group.delivery_fee = deliveryFee;
  group.tax_rate = taxRate;
  group.taxes = taxes;
  group.total = total;
  group.high_value_threshold = env.highValueConfirmThreshold;
  group.requires_high_value_confirmation = total > env.highValueConfirmThreshold;
}

function cloneGroup(group: GroupOrder): GroupOrder {
  return {
    ...group,
    restaurant: { ...group.restaurant },
    participants: group.participants.map((p) => ({ ...p })),
    items: group.items.map((item) => ({ ...item, added_by: { ...item.added_by } })),
  };
}

function isMember(group: GroupOrder, userId: string): boolean {
  return (
    group.owner_id === userId ||
    group.participants.some((p) => p.user_id === userId)
  );
}

function getDisplayName(user: User): string {
  return user.name?.trim() || user.email?.split('@')[0] || 'Guest';
}

export function createGroupOrder(
  owner: User,
  restaurantId: string,
  title?: string
): GroupOrder {
  const cleanRestId = typeof restaurantId === 'string' ? restaurantId.trim() : '';
  const restaurant = getRestaurantById(cleanRestId);
  if (!restaurant) {
    throw new CommerceError(
      404,
      'Restaurant not found',
      `No restaurant found with id "${cleanRestId}".`
    );
  }
  if (!restaurant.is_open) {
    throw new CommerceError(
      409,
      'Restaurant closed',
      `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot start a group order.`
    );
  }

  const now = new Date().toISOString();
  const groupId = `GO-${crypto.randomUUID()}`;
  const inviteCode = generateInviteCode();
  const ownerName = getDisplayName(owner);

  const group: GroupOrder = {
    group_id: groupId,
    invite_code: inviteCode,
    title:
      typeof title === 'string' && title.trim().length > 0
        ? title.trim().slice(0, 60)
        : `${ownerName}'s Group Order`,
    owner_id: owner.id,
    owner_name: ownerName,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.is_open,
    },
    status: 'OPEN',
    participants: [{ user_id: owner.id, name: ownerName, joined_at: now }],
    items: [],
    subtotal: 0,
    delivery_fee: 0,
    tax_rate: env.taxRate,
    taxes: 0,
    total: 0,
    requires_high_value_confirmation: false,
    high_value_threshold: env.highValueConfirmThreshold,
    created_at: now,
    updated_at: now,
  };

  groupsById.set(groupId, group);
  groupIdByInviteCode.set(inviteCode, groupId);
  persistGroups();
  return cloneGroup(group);
}

export function listGroupsForUser(userId: string): GroupOrder[] {
  const result: GroupOrder[] = [];
  for (const group of groupsById.values()) {
    if (isMember(group, userId)) {
      result.push(cloneGroup(group));
    }
  }
  return result.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
}

export function getGroupOrder(userId: string, groupId: string): GroupOrder {
  const group = groupsById.get(groupId.trim());
  if (!group) {
    throw new CommerceError(404, 'Group order not found', `No group order found with id "${groupId}".`);
  }
  if (!isMember(group, userId)) {
    throw new CommerceError(
      403,
      'Forbidden',
      'You are not a participant of this group order.'
    );
  }
  return cloneGroup(group);
}

export function joinGroupOrder(user: User, inviteCode: string): GroupOrder {
  const cleanCode = typeof inviteCode === 'string' ? inviteCode.trim().toUpperCase() : '';
  if (!cleanCode) {
    throw new CommerceError(400, 'Invalid invite code', 'Please provide a valid group invite code.');
  }

  const groupId = groupIdByInviteCode.get(cleanCode);
  const group = groupId ? groupsById.get(groupId) : undefined;
  if (!group) {
    throw new CommerceError(
      404,
      'Group order not found',
      `No group order found for invite code "${cleanCode}".`
    );
  }
  if (group.status !== 'OPEN') {
    throw new CommerceError(
      409,
      'Group order closed',
      `This group order is already ${group.status} and cannot accept new participants.`
    );
  }

  if (!isMember(group, user.id)) {
    group.participants.push({
      user_id: user.id,
      name: getDisplayName(user),
      joined_at: new Date().toISOString(),
    });
    group.updated_at = new Date().toISOString();
    persistGroups();
  }

  return cloneGroup(group);
}

export function addGroupItem(
  user: User,
  groupId: string,
  dishId: string,
  quantity: unknown
): GroupOrder {
  const group = groupsById.get(groupId.trim());
  if (!group) {
    throw new CommerceError(404, 'Group order not found', `No group order found with id "${groupId}".`);
  }
  if (!isMember(group, user.id)) {
    throw new CommerceError(
      403,
      'Forbidden',
      'Join this group order before adding items.'
    );
  }
  if (group.status !== 'OPEN') {
    throw new CommerceError(
      409,
      'Group order closed',
      `Cannot modify items because this group order is ${group.status}.`
    );
  }

  const cleanDishId = typeof dishId === 'string' ? dishId.trim() : '';
  const dish = getDishById(cleanDishId);
  if (!dish) {
    throw new CommerceError(404, 'Dish not found', `No dish found with id "${cleanDishId}".`);
  }

  if (
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 50
  ) {
    throw new CommerceError(
      400,
      'Invalid quantity',
      'Quantity must be a whole number between 1 and 50.'
    );
  }

  if (dish.restaurant_id !== group.restaurant.id) {
    throw new CommerceError(
      409,
      'Restaurant mismatch',
      `This group order is locked to ${group.restaurant.name} (${group.restaurant.id}).`
    );
  }

  // Enforce the adding participant's OWN dietary & allergen guardrails.
  assertDishAllowedForUser(dish, user);

  const now = new Date().toISOString();
  const existingItem = group.items.find(
    (item) => item.dish_id === dish.id && item.added_by.user_id === user.id
  );

  if (existingItem) {
    existingItem.quantity += quantity;
    existingItem.line_total = roundMoney(existingItem.unit_price * existingItem.quantity);
  } else {
    const newItem: GroupCartItem = {
      item_id: `GI-${crypto.randomUUID().slice(0, 8)}`,
      dish_id: dish.id,
      restaurant_id: dish.restaurant_id,
      name: dish.name,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      unit_price: dish.price,
      quantity,
      line_total: roundMoney(dish.price * quantity),
      prep_minutes: dish.prep_minutes,
      added_by: {
        user_id: user.id,
        name: getDisplayName(user),
      },
      added_at: now,
    };
    group.items.push(newItem);
  }

  recalcTotals(group);
  group.updated_at = now;
  persistGroups();
  return cloneGroup(group);
}

export function removeGroupItem(
  user: User,
  groupId: string,
  itemId: string
): GroupOrder {
  const group = groupsById.get(groupId.trim());
  if (!group) {
    throw new CommerceError(404, 'Group order not found', `No group order found with id "${groupId}".`);
  }
  if (!isMember(group, user.id)) {
    throw new CommerceError(403, 'Forbidden', 'You are not a participant of this group order.');
  }
  if (group.status !== 'OPEN') {
    throw new CommerceError(409, 'Group order closed', 'Cannot remove items from a closed group order.');
  }

  const idx = group.items.findIndex((i) => i.item_id === itemId);
  if (idx === -1) {
    throw new CommerceError(404, 'Item not found', `Item "${itemId}" not found in group cart.`);
  }

  const target = group.items[idx];
  if (target.added_by.user_id !== user.id && group.owner_id !== user.id) {
    throw new CommerceError(
      403,
      'Forbidden',
      'Only the person who added this item or the group owner can remove it.'
    );
  }

  group.items.splice(idx, 1);
  recalcTotals(group);
  group.updated_at = new Date().toISOString();
  persistGroups();
  return cloneGroup(group);
}

export function placeGroupOrder(
  owner: User,
  groupId: string,
  options: { confirmed?: unknown; highValueConfirmed?: unknown }
): { group: GroupOrder; order: Order } {
  const group = groupsById.get(groupId.trim());
  if (!group) {
    throw new CommerceError(404, 'Group order not found', `No group order found with id "${groupId}".`);
  }
  if (group.owner_id !== owner.id) {
    throw new CommerceError(
      403,
      'Forbidden',
      'Only the group owner can confirm and place the final group order.'
    );
  }
  if (group.status !== 'OPEN') {
    throw new CommerceError(
      409,
      'Group order closed',
      `This group order is already ${group.status}.`
    );
  }
  if (group.items.length === 0) {
    throw new CommerceError(400, 'Empty group cart', 'Add at least one dish before placing the group order.');
  }

  const restaurant = getRestaurantById(group.restaurant.id);
  if (!restaurant || !restaurant.is_open) {
    throw new CommerceError(
      409,
      'Restaurant closed',
      `Restaurant "${group.restaurant.name}" is currently closed and cannot accept orders.`
    );
  }

  recalcTotals(group);

  // Re-validate every group item against the adding participant's live diet & allergen profile.
  for (const item of group.items) {
    const liveDish = getDishById(item.dish_id);
    if (!liveDish) {
      throw new CommerceError(
        404,
        'Dish not found',
        `Dish "${item.name}" is no longer available on the menu.`
      );
    }
    const participantUser = getUserById(item.added_by.user_id);
    if (participantUser) {
      assertDishAllowedForUser(liveDish, participantUser);
    }
  }

  if (options.confirmed !== true) {
    throw new CommerceError(
      409,
      'Confirmation required',
      'Explicit confirmation (confirmed: true) is required to place the group order.'
    );
  }

  if (group.requires_high_value_confirmation && options.highValueConfirmed !== true) {
    throw new CommerceError(
      409,
      'High-value confirmation required',
      `Group order total (₹${group.total}) exceeds ₹${group.high_value_threshold}. Second confirmation (highValueConfirmed: true) is required.`
    );
  }

  const now = new Date().toISOString();
  const prepMinutes = Math.max(...group.items.map((item) => item.prep_minutes));
  const eta = calculateEta(restaurant, prepMinutes);

  const order: Order = {
    order_id: `ORD-${crypto.randomUUID()}`,
    user_id: owner.id,
    confirmation_id: `GRP-CNF-${group.invite_code}`,
    restaurant: { ...group.restaurant },
    items: group.items.map((item) => ({
      dish_id: item.dish_id,
      restaurant_id: item.restaurant_id,
      name: `${item.name} (${item.added_by.name})`,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      unit_price: item.unit_price,
      quantity: item.quantity,
      line_total: item.line_total,
      prep_minutes: item.prep_minutes,
    })),
    subtotal: group.subtotal,
    delivery_fee: group.delivery_fee,
    tax_rate: group.tax_rate,
    taxes: group.taxes,
    total: group.total,
    eta,
    status: 'PLACED',
    can_cancel: true,
    status_history: [{ status: 'PLACED', timestamp: now }],
    created_at: now,
    updated_at: now,
  };

  group.status = 'PLACED';
  group.order_id = order.order_id;
  group.updated_at = now;
  persistGroups();

  const registered = registerExternalOrder(order);
  return { group: cloneGroup(group), order: registered };
}
