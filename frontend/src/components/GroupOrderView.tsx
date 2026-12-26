import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatInr } from '../lib/format';
import type {
  Dish,
  GroupOrder,
  Order,
  RestaurantSearchResult,
  User,
} from '../types/api';
import { VegBadge } from './VegBadge';

interface GroupOrderViewProps {
  token: string;
  user: User;
  initialInviteCode?: string;
  onOrderPlaced: (order: Order) => void;
  onToast: (type: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function GroupOrderView({
  token,
  user,
  initialInviteCode,
  onOrderPlaced,
  onToast,
}: GroupOrderViewProps) {
  const [groups, setGroups] = useState<GroupOrder[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [restaurants, setRestaurants] = useState<RestaurantSearchResult[]>([]);
  const [newRestId, setNewRestId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [joinCode, setJoinCode] = useState(initialInviteCode ?? '');

  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [confirmChecked, setConfirmChecked] = useState(false);
  const [highValueChecked, setHighValueChecked] = useState(false);

  const activeGroup = groups.find((g) => g.group_id === activeGroupId) ?? null;

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listGroups(token);
      setGroups(res.groups);
      setActiveGroupId((prev) =>
        prev && res.groups.some((g) => g.group_id === prev)
          ? prev
          : (res.groups[0]?.group_id ?? null)
      );
    } catch {
      // handled gracefully
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadGroups();
    api
      .searchRestaurants({ city: user.city, diet: user.diet }, token)
      .then((res) => {
        const open = res.restaurants.filter((r) => r.is_open);
        setRestaurants(open);
        if (open.length > 0) setNewRestId(open[0].id);
      })
      .catch(() => {});
  }, [loadGroups, token, user.city, user.diet]);

  useEffect(() => {
    if (!activeGroup) {
      setMenuDishes([]);
      return;
    }
    setConfirmChecked(false);
    setHighValueChecked(false);
    setMenuLoading(true);
    api
      .getMenu(activeGroup.restaurant.id, token)
      .then((res) => setMenuDishes(res.dishes))
      .catch(() => setMenuDishes([]))
      .finally(() => setMenuLoading(false));
  }, [activeGroup?.group_id, activeGroup?.restaurant.id, token]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRestId) return;
    setBusy(true);
    try {
      const created = await api.createGroup(token, {
        restaurantId: newRestId,
        title: newTitle.trim() || undefined,
      });
      setGroups((prev) => [created, ...prev]);
      setActiveGroupId(created.group_id);
      setNewTitle('');
      onToast('success', 'Group order created!', `Invite code: ${created.invite_code}`);
    } catch (err) {
      onToast(
        'error',
        err instanceof ApiError ? err.code : 'Create failed',
        err instanceof ApiError ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      const joined = await api.joinGroup(token, joinCode.trim());
      setGroups((prev) => {
        const exists = prev.some((g) => g.group_id === joined.group_id);
        return exists
          ? prev.map((g) => (g.group_id === joined.group_id ? joined : g))
          : [joined, ...prev];
      });
      setActiveGroupId(joined.group_id);
      setJoinCode('');
      onToast('success', 'Joined group order!', joined.title);
    } catch (err) {
      onToast(
        'error',
        err instanceof ApiError ? err.code : 'Join failed',
        err instanceof ApiError ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddItem = async (dish: Dish) => {
    if (!activeGroup) return;
    setBusy(true);
    try {
      const updated = await api.addGroupItem(token, activeGroup.group_id, dish.id, 1);
      setGroups((prev) =>
        prev.map((g) => (g.group_id === updated.group_id ? updated : g))
      );
      onToast('success', `Added ${dish.name}`, `Shared total: ${formatInr(updated.total)}`);
    } catch (err) {
      onToast(
        err instanceof ApiError && err.status === 422 ? 'warning' : 'error',
        err instanceof ApiError ? err.code : 'Could not add item',
        err instanceof ApiError ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!activeGroup) return;
    setBusy(true);
    try {
      const updated = await api.removeGroupItem(token, activeGroup.group_id, itemId);
      setGroups((prev) =>
        prev.map((g) => (g.group_id === updated.group_id ? updated : g))
      );
      onToast('info', 'Item removed from group cart');
    } catch (err) {
      onToast(
        'error',
        err instanceof ApiError ? err.code : 'Remove failed',
        err instanceof ApiError ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePlace = async () => {
    if (!activeGroup) return;
    setBusy(true);
    try {
      const res = await api.placeGroupOrder(token, activeGroup.group_id, {
        confirmed: confirmChecked,
        highValueConfirmed: activeGroup.requires_high_value_confirmation
          ? highValueChecked
          : undefined,
      });
      setGroups((prev) =>
        prev.map((g) => (g.group_id === res.group.group_id ? res.group : g))
      );
      onToast('success', 'Group order placed!', `Order ${res.order.order_id} created.`);
      onOrderPlaced(res.order);
    } catch (err) {
      onToast(
        'error',
        err instanceof ApiError ? err.code : 'Place failed',
        err instanceof ApiError ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => onToast('success', `${label} copied!`, text),
      () => onToast('info', label, text)
    );
  };

  const isOwner = activeGroup?.owner_id === user.id;

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1
              className="text-2xl font-bold tracking-tight text-[#1F1D1A] sm:text-3xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Group Ordering
            </h1>
            <p className="mt-1 text-sm text-[#5C564E]">
              Share an invite code, build a cart together, and let the owner confirm the final order.
            </p>
          </div>
          <button
            type="button"
            onClick={loadGroups}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E0D5] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F1D1A] hover:bg-[#FAF7F2]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Create & Join Row */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <form
            onSubmit={handleCreate}
            className="rounded-3xl border border-[#E8E0D5] bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-bold text-[#1F1D1A]">Create a Group Order</h2>
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Friday Team Lunch"
                className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
              />
              <select
                value={newRestId}
                onChange={(e) => setNewRestId(e.target.value)}
                className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.cuisine} · {r.city})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy || !newRestId}
                className="w-full rounded-xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
              >
                Create Group Order
              </button>
            </div>
          </form>

          <form
            onSubmit={handleJoin}
            className="rounded-3xl border border-[#E8E0D5] bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-bold text-[#1F1D1A]">Join with Invite Code</h2>
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g., GRP-4K9M2P"
                className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2 font-mono text-sm uppercase focus:border-[#EA580C] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !joinCode.trim()}
                className="w-full rounded-xl bg-[#1F1D1A] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#3A3631] disabled:opacity-50"
              >
                Join Group
              </button>
            </div>
          </form>
        </div>

        {/* Group Selector Tabs */}
        {groups.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {groups.map((g) => (
              <button
                key={g.group_id}
                type="button"
                onClick={() => setActiveGroupId(g.group_id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  g.group_id === activeGroupId
                    ? 'border-[#EA580C] bg-[#FFF1E6] text-[#C2410C]'
                    : 'border-[#E8E0D5] bg-white text-[#5C564E] hover:border-[#D4C8B8]'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                {g.title}
                <span className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-bold">
                  {g.status}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {/* Active Group Workspace */}
        {activeGroup ? (
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Shared Cart + Invite + Checkout */}
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-3xl border border-[#E8E0D5] bg-white p-5 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-[#1F1D1A]">{activeGroup.title}</h3>
                    <p className="text-xs text-[#5C564E]">
                      {activeGroup.restaurant.name} · Host: {activeGroup.owner_name}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#FFF1E6] px-2.5 py-0.5 text-[10px] font-bold text-[#C2410C]">
                    {activeGroup.status}
                  </span>
                </div>

                {/* Invite Code & Shareable Link */}
                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-[#FAF7F2] p-3">
                  <code className="font-mono text-sm font-bold text-[#1F1D1A]">
                    {activeGroup.invite_code}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(activeGroup.invite_code, 'Invite code')}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5C564E] border border-[#E8E0D5] hover:text-[#EA580C]"
                  >
                    <Copy className="h-3 w-3" />
                    Code
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `${window.location.origin}/?group=${activeGroup.invite_code}`,
                        'Invite link'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5C564E] border border-[#E8E0D5] hover:text-[#EA580C]"
                  >
                    <Link2 className="h-3 w-3" />
                    Link
                  </button>
                </div>

                {/* Participants */}
                <div className="mt-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8C847A]">
                    Participants ({activeGroup.participants.length})
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {activeGroup.participants.map((p) => (
                      <span
                        key={p.user_id}
                        className="rounded-full bg-[#F4EFE6] px-2.5 py-0.5 text-[11px] font-semibold text-[#1F1D1A]"
                      >
                        {p.name}
                        {p.user_id === activeGroup.owner_id ? ' (Host)' : ''}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Shared Items */}
                <div className="mt-4 divide-y divide-[#EFE8DC] border-t border-[#E8E0D5]">
                  {activeGroup.items.length === 0 ? (
                    <p className="py-4 text-center text-xs text-[#8C847A]">
                      No items yet. Pick dishes from the menu →
                    </p>
                  ) : (
                    activeGroup.items.map((item) => (
                      <div key={item.item_id} className="flex items-start justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#1F1D1A]">
                            {item.quantity}× {item.name}
                          </p>
                          <p className="text-[10px] font-medium text-[#8C847A]">
                            Added by {item.added_by.name}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#1F1D1A]">
                            {formatInr(item.line_total)}
                          </span>
                          {activeGroup.status === 'OPEN' &&
                          (item.added_by.user_id === user.id || isOwner) ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.item_id)}
                              className="rounded p-1 text-[#9A9186] hover:bg-red-50 hover:text-red-600"
                              aria-label={`Remove ${item.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Totals */}
                <div className="mt-3 space-y-1 border-t border-[#E8E0D5] pt-3 text-xs">
                  <div className="flex justify-between text-[#5C564E]">
                    <span>Combined subtotal</span>
                    <span>{formatInr(activeGroup.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#5C564E]">
                    <span>Delivery fee</span>
                    <span>{formatInr(activeGroup.delivery_fee)}</span>
                  </div>
                  <div className="flex justify-between text-[#5C564E]">
                    <span>Taxes ({Math.round(activeGroup.tax_rate * 100)}%)</span>
                    <span>{formatInr(activeGroup.taxes)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 text-sm font-bold text-[#1F1D1A]">
                    <span>Combined Total</span>
                    <span>{formatInr(activeGroup.total)}</span>
                  </div>
                </div>

                {/* Owner Checkout */}
                {activeGroup.status === 'OPEN' && isOwner && activeGroup.items.length > 0 ? (
                  <div className="mt-4 space-y-2.5 border-t border-[#E8E0D5] pt-4">
                    <label className="flex cursor-pointer items-start gap-2 text-xs text-[#1F1D1A]">
                      <input
                        type="checkbox"
                        checked={confirmChecked}
                        onChange={(e) => setConfirmChecked(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded accent-[#EA580C]"
                      />
                      <span>
                        I confirm placing this group order for{' '}
                        <strong>{formatInr(activeGroup.total)}</strong>.
                      </span>
                    </label>

                    {activeGroup.requires_high_value_confirmation ? (
                      <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs font-medium text-amber-950">
                        <input
                          type="checkbox"
                          checked={highValueChecked}
                          onChange={(e) => setHighValueChecked(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded accent-[#EA580C]"
                        />
                        <span>
                          2nd confirmation: total exceeds ₹{activeGroup.high_value_threshold}. Place anyway.
                        </span>
                      </label>
                    ) : null}

                    <button
                      type="button"
                      onClick={handlePlace}
                      disabled={
                        busy ||
                        !confirmChecked ||
                        (activeGroup.requires_high_value_confirmation && !highValueChecked)
                      }
                      className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-[#EA580C] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Confirm & Place Group Order
                    </button>
                  </div>
                ) : activeGroup.status === 'OPEN' && !isOwner ? (
                  <div className="mt-4 flex items-center gap-2 rounded-xl bg-[#FAF7F2] px-3 py-2 text-[11px] font-medium text-[#5C564E]">
                    <ShieldCheck className="h-4 w-4 text-[#EA580C]" />
                    Waiting for {activeGroup.owner_name} (host) to confirm the final order.
                  </div>
                ) : activeGroup.order_id ? (
                  <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                    Placed as Order <code>{activeGroup.order_id}</code>
                  </p>
                ) : null}
              </div>
            </div>

            {/* Menu to add items */}
            <div className="lg:col-span-7">
              <div className="rounded-3xl border border-[#E8E0D5] bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-[#1F1D1A]">
                  {activeGroup.restaurant.name} Menu
                </h3>
                <p className="mt-0.5 text-xs text-[#8C847A]">
                  Automatically checked against your {user.diet} preference and allergies.
                </p>

                {menuLoading ? (
                  <div className="mt-4 space-y-2">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="h-16 animate-pulse rounded-xl bg-[#F4EFE6]" />
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 grid max-h-[520px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
                    {menuDishes.map((dish) => (
                      <div
                        key={dish.id}
                        className="flex flex-col justify-between rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2]/60 p-3"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-[#1F1D1A]">{dish.name}</p>
                            <span className="shrink-0 text-xs font-bold text-[#1F1D1A]">
                              {formatInr(dish.price)}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <VegBadge vegType={dish.veg_type} />
                            {dish.allergens.length > 0 ? (
                              <span className="text-[10px] text-[#8C847A]">
                                {dish.allergens.join(', ')}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        {activeGroup.status === 'OPEN' ? (
                          <button
                            type="button"
                            onClick={() => handleAddItem(dish)}
                            disabled={busy}
                            className="mt-2.5 inline-flex items-center justify-center gap-1 rounded-xl bg-[#EA580C] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#C2410C] disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" />
                            Add to Group
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : !loading ? (
          <div className="mt-8 rounded-3xl border border-dashed border-[#D8CEC0] bg-white/70 px-6 py-12 text-center">
            <Users className="mx-auto h-10 w-10 text-[#C5B9AA]" />
            <p className="mt-3 text-sm font-semibold text-[#1F1D1A]">
              No active group orders yet
            </p>
            <p className="mt-1 text-xs text-[#5C564E]">
              Create a group order above or enter a friend's invite code to join.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
