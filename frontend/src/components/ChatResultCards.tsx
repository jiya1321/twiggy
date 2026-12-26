import {
  Clock,
  Plus,
  ShoppingBag,
  Star,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { formatAllergen, formatInr } from '../lib/format';
import type {
  Dish,
  GenieToolCallTrace,
  RestaurantSearchResult,
  User,
} from '../types/api';
import { JainBadge, SpiceLevel, VegBadge } from './VegBadge';

interface ChatResultCardsProps {
  user: User;
  toolCalls: GenieToolCallTrace[];
  busyDishId: string | null;
  onAddToCart: (dish: Dish) => void;
  onViewMenu: (restaurantId: string) => void;
  onOpenOrders: () => void;
}

function isDishSafeForUser(dish: Dish, user: User): boolean {
  if (user.diet === 'veg' && dish.veg_type !== 'veg') return false;
  if (user.diet === 'eggetarian' && dish.veg_type === 'nonveg') return false;
  if (user.diet === 'jain' && (dish.veg_type !== 'veg' || !dish.jain_friendly)) {
    return false;
  }
  if (user.allergens.length > 0 && Array.isArray(dish.allergens)) {
    const blocked = new Set(user.allergens.map((a) => a.toLowerCase()));
    if (dish.allergens.some((a) => blocked.has(a.toLowerCase()))) return false;
  }
  return true;
}

export function ChatResultCards({
  user,
  toolCalls,
  busyDishId,
  onAddToCart,
  onViewMenu,
  onOpenOrders,
}: ChatResultCardsProps) {
  if (!toolCalls || toolCalls.length === 0) return null;

  // Extract latest real restaurants or dishes returned during this assistant turn.
  let restaurants: RestaurantSearchResult[] = [];
  let menuDishes: Dish[] = [];
  let menuRestaurantName = '';
  let menuIsOpen = true;
  let orderPlacedBanner: { restaurant: string; total: number; status: string } | null =
    null;
  let cartSummaryChip: { count: number; subtotal: number } | null = null;

  for (const call of toolCalls) {
    if (!call.ok || !call.result || typeof call.result !== 'object') continue;
    const res = call.result as Record<string, unknown>;

    if (call.name === 'search_restaurants' && Array.isArray(res.restaurants)) {
      restaurants = (res.restaurants as RestaurantSearchResult[]).slice(0, 4);
    }

    if (call.name === 'get_menu' && Array.isArray(res.dishes)) {
      const rest = res.restaurant as { name?: string; is_open?: boolean } | undefined;
      menuRestaurantName = rest?.name ?? '';
      menuIsOpen = rest?.is_open !== false;
      menuDishes = (res.dishes as Dish[])
        .filter((d) => isDishSafeForUser(d, user))
        .slice(0, 6);
    }

    if (
      (call.name === 'add_to_cart' || call.name === 'view_cart') &&
      res.cart &&
      typeof res.cart === 'object'
    ) {
      const cart = res.cart as { item_count?: number; subtotal?: number };
      if (typeof cart.item_count === 'number' && typeof cart.subtotal === 'number') {
        cartSummaryChip = { count: cart.item_count, subtotal: cart.subtotal };
      }
    }

    if (call.name === 'place_order' && res.order && typeof res.order === 'object') {
      const order = res.order as {
        restaurant?: { name?: string };
        total?: number;
        status?: string;
      };
      if (order.restaurant?.name && typeof order.total === 'number') {
        orderPlacedBanner = {
          restaurant: order.restaurant.name,
          total: order.total,
          status: order.status ?? 'PLACED',
        };
      }
    }
  }

  const hasContent =
    restaurants.length > 0 ||
    menuDishes.length > 0 ||
    orderPlacedBanner !== null ||
    cartSummaryChip !== null;

  if (!hasContent) return null;

  return (
    <div className="mt-3 space-y-3">
      {/* Restaurant suggestion cards */}
      {restaurants.length > 0 && menuDishes.length === 0 ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {restaurants.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onViewMenu(r.id)}
              className="group flex flex-col justify-between rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2] p-3 text-left transition hover:border-[#EA580C]/50 hover:bg-[#FFF8F2]"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-xs font-bold text-[#1F1D1A] group-hover:text-[#EA580C]">
                    {r.name}
                  </p>
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      r.is_open
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {r.is_open ? 'Open' : 'Closed'}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#5C564E]">{r.cuisine}</p>
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-[#1F1D1A]">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {r.rating.toFixed(1)}
                </span>
                <span className="inline-flex items-center gap-1 text-[#5C564E]">
                  <Clock className="h-3 w-3 text-[#EA580C]" />
                  {r.eta.total_minutes} min
                </span>
                <span className="font-semibold text-[#EA580C]">
                  Menu <ArrowRight className="inline h-3 w-3" />
                </span>
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {/* Menu dish cards with real Add to Cart buttons */}
      {menuDishes.length > 0 ? (
        <div className="space-y-2">
          {menuRestaurantName ? (
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#8C847A]">
              Popular dishes from {menuRestaurantName}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {menuDishes.map((dish) => {
              const busy = busyDishId === dish.id;
              return (
                <div
                  key={dish.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2] p-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-[#1F1D1A]">{dish.name}</p>
                      <span className="shrink-0 text-xs font-bold text-[#1F1D1A]">
                        {formatInr(dish.price)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <VegBadge vegType={dish.veg_type} />
                      {dish.jain_friendly ? <JainBadge /> : null}
                      <SpiceLevel level={dish.spice_level} />
                    </div>
                    <div className="mt-2 flex items-center gap-2.5 text-[10px] text-[#5C564E]">
                      <span className="inline-flex items-center gap-0.5 font-semibold">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {dish.rating.toFixed(1)}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="h-3 w-3 text-[#EA580C]" />
                        {dish.prep_minutes} min
                      </span>
                    </div>
                    {dish.allergens.length > 0 ? (
                      <p className="mt-1.5 text-[10px] text-[#8C847A]">
                        Contains {dish.allergens.map(formatAllergen).join(', ')}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[10px] text-emerald-700">
                        No listed allergens
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onAddToCart(dish)}
                    disabled={busy || !menuIsOpen}
                    className="mt-2.5 inline-flex items-center justify-center gap-1 rounded-xl bg-[#EA580C] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-45"
                  >
                    <Plus className="h-3 w-3" />
                    {busy ? 'Adding...' : menuIsOpen ? 'Add to Cart' : 'Closed'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Friendly cart confirmation chip */}
      {cartSummaryChip && !orderPlacedBanner ? (
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1E6] px-3 py-1 text-[11px] font-semibold text-[#C2410C]">
          <ShoppingBag className="h-3.5 w-3.5" />
          Cart: {cartSummaryChip.count} item{cartSummaryChip.count === 1 ? '' : 's'} ·{' '}
          {formatInr(cartSummaryChip.subtotal)}
        </div>
      ) : null}

      {/* Order placed banner */}
      {orderPlacedBanner ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Order placed with {orderPlacedBanner.restaurant} ·{' '}
            {formatInr(orderPlacedBanner.total)}
          </span>
          <button
            type="button"
            onClick={onOpenOrders}
            className="font-bold text-emerald-800 underline hover:text-emerald-950"
          >
            Track Order
          </button>
        </div>
      ) : null}
    </div>
  );
}
