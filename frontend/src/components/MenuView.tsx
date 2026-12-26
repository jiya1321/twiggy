import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Plus,
  Star,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatAllergen, formatInr } from '../lib/format';
import type { Dish, MenuResponse, Restaurant, User } from '../types/api';
import { JainBadge, SpiceLevel, VegBadge } from './VegBadge';

interface MenuViewProps {
  token: string;
  restaurantId: string;
  user: User;
  busyDishId: string | null;
  onBack: () => void;
  onAddToCart: (dish: Dish) => void;
}

export function MenuView({
  token,
  restaurantId,
  user,
  busyDishId,
  onBack,
  onAddToCart,
}: MenuViewProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([api.getRestaurant(restaurantId), api.getMenu(restaurantId, token)])
      .then(([restData, menuData]) => {
        if (!cancelled) {
          setRestaurant(restData);
          setMenu(menuData);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load menu.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [restaurantId, token]);

  const dietLabel =
    user.diet === 'veg'
      ? 'vegetarian'
      : user.diet === 'jain'
        ? 'Jain'
        : user.diet === 'eggetarian'
          ? 'eggetarian'
          : 'non-vegetarian';

  const checkCompatibility = (dish: Dish): { ok: boolean; reason?: string } => {
    if (user.diet === 'veg' && dish.veg_type !== 'veg') {
      return { ok: false, reason: `Sorry, this dish is not compatible with your ${dietLabel} preference.` };
    }
    if (user.diet === 'eggetarian' && dish.veg_type === 'nonveg') {
      return { ok: false, reason: `Sorry, this dish is not compatible with your ${dietLabel} preference.` };
    }
    if (user.diet === 'jain' && (dish.veg_type !== 'veg' || !dish.jain_friendly)) {
      return { ok: false, reason: `Sorry, this dish is not compatible with your Jain preference.` };
    }
    const lowerUser = user.allergens.map((a) => a.toLowerCase());
    const conflicts = dish.allergens.filter((a) => lowerUser.includes(a.toLowerCase()));
    if (conflicts.length > 0) {
      return { ok: false, reason: `Contains restricted allergen: ${conflicts.join(', ')}.` };
    }
    return { ok: true };
  };

  // Never show blocked dishes as orderable recommendations.
  const dishes = menu?.dishes ?? [];
  const displayedDishes = dishes.filter((d) => checkCompatibility(d).ok);

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <button
          type="button"
          onClick={onBack}
          className="mb-4 inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-[#5C564E] transition hover:bg-[#F4EFE6] hover:text-[#1F1D1A]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to restaurants
        </button>

        {loading ? (
          <div className="space-y-4">
            <div className="h-32 animate-pulse rounded-3xl bg-white border border-[#E8E0D5]" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {Array.from({ length: 6 }, (_, i) => (
                <div
                  key={i}
                  className="h-36 animate-pulse rounded-2xl border border-[#E8E0D5] bg-white"
                />
              ))}
            </div>
          </div>
        ) : error ? (
          <div
            className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm font-medium text-red-700"
            role="alert"
          >
            {error}
          </div>
        ) : restaurant && menu ? (
          <>
            {/* Restaurant Header */}
            <div className="rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1
                      className="text-2xl font-bold text-[#1F1D1A] sm:text-3xl"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {restaurant.name}
                    </h1>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        restaurant.is_open
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {restaurant.is_open ? 'Open Now' : 'Closed'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#5C564E]">
                    {restaurant.cuisine} · {restaurant.city} · Hours: {restaurant.open_hours}
                  </p>
                  <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#8C847A]">
                    {restaurant.description}
                  </p>
                </div>

                <div className="flex items-center gap-3 rounded-2xl bg-[#FAF7F2] px-4 py-2.5">
                  <span className="inline-flex items-center gap-1 text-sm font-bold text-[#1F1D1A]">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                    {restaurant.rating.toFixed(1)}
                  </span>
                  <span className="text-[#D8CEC0]">|</span>
                  <span className="text-xs font-semibold text-[#5C564E]">
                    {menu.count} dishes
                  </span>
                </div>
              </div>

              {!restaurant.is_open ? (
                <div className="mt-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    This restaurant is closed right now. You can browse its menu, and ordering will reopen soon.
                  </span>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0E9DE] pt-3">
                <span className="text-xs font-semibold text-emerald-700">
                  Strictly filtered for your <span className="capitalize">{dietLabel}</span>
                  {user.allergens.length > 0 ? ` & allergy (${user.allergens.join(', ')})` : ''} profile
                </span>
                <span className="text-xs text-[#8C847A]">
                  {displayedDishes.length} matching dish{displayedDishes.length === 1 ? '' : 'es'}
                </span>
              </div>
            </div>

            {/* Dish Grid */}
            {displayedDishes.length === 0 ? (
              <div className="mt-6 rounded-3xl border border-dashed border-[#D8CEC0] bg-white/80 px-6 py-12 text-center">
                <p className="text-sm font-bold text-[#1F1D1A]">
                  No matching dishes found for your {dietLabel} preference
                </p>
                <p className="mt-1 text-xs text-[#5C564E]">
                  This restaurant has no dishes that match your current dietary and allergy settings.
                </p>
              </div>
            ) : (
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              {displayedDishes.map((dish) => {
                const compat = checkCompatibility(dish);
                const busy = busyDishId === dish.id;
                return (
                  <div
                    key={dish.id}
                    className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-xs transition ${
                      compat.ok
                        ? 'border-[#E8E0D5] hover:border-[#EA580C]/40'
                        : 'border-[#E8E0D5]/80 bg-[#FAF7F2]/60'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[#1F1D1A]">{dish.name}</h3>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <VegBadge vegType={dish.veg_type} />
                            {dish.jain_friendly ? <JainBadge /> : null}
                            <SpiceLevel level={dish.spice_level} />
                          </div>
                        </div>
                        <span className="shrink-0 text-base font-bold text-[#1F1D1A]">
                          {formatInr(dish.price)}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#5C564E]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-[#EA580C]" />
                          {dish.prep_minutes} min prep
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          {dish.rating.toFixed(1)}
                        </span>
                      </div>

                      {dish.allergens.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#8C847A]">
                            Allergens:
                          </span>
                          {dish.allergens.map((a) => (
                            <span
                              key={a}
                              className="rounded-full bg-[#F4EFE6] px-2 py-0.5 text-[10px] font-semibold text-[#5C564E]"
                            >
                              {formatAllergen(a)}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2.5 text-[11px] text-emerald-700">
                          No listed allergens
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#F0E9DE] pt-3">
                      {!compat.ok ? (
                        <span className="text-[11px] font-semibold text-amber-700">
                          {compat.reason}
                        </span>
                      ) : (
                        <span className="text-[11px] text-emerald-700">Matches your profile</span>
                      )}

                      <button
                        type="button"
                        onClick={() => onAddToCart(dish)}
                        disabled={busy || !compat.ok}
                        className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                          compat.ok
                            ? 'bg-[#EA580C] text-white hover:bg-[#C2410C]'
                            : 'cursor-not-allowed border border-[#E8E0D5] bg-[#F4EFE6] text-[#8C847A]'
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {busy ? 'Adding...' : 'Add to Cart'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
