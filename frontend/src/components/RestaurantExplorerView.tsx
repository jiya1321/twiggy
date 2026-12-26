import { useEffect, useState } from 'react';
import {
  Clock,
  Filter,
  Search,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { formatInr, formatPriceBand } from '../lib/format';
import type { Diet, RestaurantSearchResult, User } from '../types/api';

interface RestaurantExplorerViewProps {
  token: string;
  user: User;
  cities: string[];
  cuisines: string[];
  onSelectRestaurant: (restaurantId: string) => void;
}

export function RestaurantExplorerView({
  token,
  user,
  cities,
  cuisines,
  onSelectRestaurant,
}: RestaurantExplorerViewProps) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('');
  const [diet, setDiet] = useState<Diet | ''>(user.diet);
  const [minRating, setMinRating] = useState<number>(0);
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [searchText, setSearchText] = useState('');

  const [restaurants, setRestaurants] = useState<RestaurantSearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const allowedDiets: Diet[] =
    user.diet === 'jain'
      ? ['jain']
      : user.diet === 'veg'
        ? ['veg', 'jain']
        : user.diet === 'eggetarian'
          ? ['eggetarian', 'veg', 'jain']
          : ['nonveg', 'eggetarian', 'veg', 'jain'];

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    api
      .searchRestaurants(
        {
          city: city || undefined,
          cuisine: cuisine || undefined,
          diet: diet || undefined,
          minRating: minRating > 0 ? minRating : undefined,
          maxPrice: maxPrice ? Number(maxPrice) : undefined,
        },
        token
      )
      .then((res) => {
        if (!cancelled) setRestaurants(res.restaurants);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load restaurants.');
          setRestaurants([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [city, cuisine, diet, minRating, maxPrice, token]);

  const filtered = searchText.trim()
    ? restaurants.filter(
        (r) =>
          r.name.toLowerCase().includes(searchText.trim().toLowerCase()) ||
          r.cuisine.toLowerCase().includes(searchText.trim().toLowerCase())
      )
    : restaurants;

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1
              className="text-2xl font-bold tracking-tight text-[#1F1D1A] sm:text-3xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Explore Restaurants
            </h1>
            <p className="mt-1 text-sm text-[#5C564E]">
              Filtered automatically for your{' '}
              <strong className="capitalize text-[#1F1D1A]">{user.diet}</strong> diet
              {user.allergens.length > 0 ? ` · excluding ${user.allergens.join(', ')}` : ''}.
            </p>
          </div>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#5C564E] border border-[#E8E0D5]">
            {loading ? 'Loading...' : `${filtered.length} restaurant${filtered.length === 1 ? '' : 's'}`}
          </span>
        </div>

        {/* Filters */}
        <div className="mt-5 rounded-3xl border border-[#E8E0D5] bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#8C847A]">
            <Filter className="h-3.5 w-3.5 text-[#EA580C]" />
            Filters
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9A9186]" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search name or cuisine..."
                className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] py-2 pr-3 pl-9 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:outline-none"
                aria-label="Search restaurants"
              />
            </div>

            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2 text-sm text-[#1F1D1A] focus:border-[#EA580C] focus:outline-none"
              aria-label="Filter by city"
            >
              <option value="">All cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              className="rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2 text-sm text-[#1F1D1A] focus:border-[#EA580C] focus:outline-none"
              aria-label="Filter by cuisine"
            >
              <option value="">All cuisines</option>
              {cuisines.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2 text-sm capitalize text-[#1F1D1A] focus:border-[#EA580C] focus:outline-none"
              aria-label="Filter by diet"
            >
              {allowedDiets.map((d) => (
                <option key={d} value={d} className="capitalize">
                  {d}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <select
                value={minRating}
                onChange={(e) => setMinRating(Number(e.target.value))}
                className="w-1/2 rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-2 py-2 text-sm text-[#1F1D1A] focus:border-[#EA580C] focus:outline-none"
                aria-label="Minimum rating"
              >
                <option value={0}>Any ★</option>
                <option value={3.5}>3.5+ ★</option>
                <option value={4}>4.0+ ★</option>
                <option value={4.5}>4.5+ ★</option>
              </select>

              <input
                type="number"
                min={50}
                step={50}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max ₹"
                className="w-1/2 rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-2.5 py-2 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:outline-none"
                aria-label="Maximum dish price"
              />
            </div>
          </div>
        </div>

        {error ? (
          <div
            className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700"
            role="alert"
          >
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="h-48 animate-pulse rounded-3xl border border-[#E8E0D5] bg-white p-5"
              >
                <div className="h-5 w-2/3 rounded bg-[#F4EFE6]" />
                <div className="mt-2 h-3.5 w-1/3 rounded bg-[#F4EFE6]" />
                <div className="mt-6 h-10 rounded-xl bg-[#FAF7F2]" />
                <div className="mt-5 flex justify-between">
                  <div className="h-4 w-16 rounded bg-[#F4EFE6]" />
                  <div className="h-4 w-16 rounded bg-[#F4EFE6]" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-dashed border-[#D8CEC0] bg-white/70 px-6 py-14 text-center">
            <UtensilsCrossed className="mx-auto h-10 w-10 text-[#C5B9AA]" />
            <p className="mt-3 text-base font-semibold text-[#1F1D1A]">
              No matching restaurants found
            </p>
            <p className="mt-1 text-sm text-[#5C564E]">
              Try widening your cuisine, rating, or max dish price filters.
            </p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectRestaurant(r.id)}
                className="group flex flex-col rounded-3xl border border-[#E8E0D5] bg-white p-5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-[#EA580C]/50 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-[#1F1D1A] group-hover:text-[#EA580C]">
                      {r.name}
                    </h2>
                    <p className="mt-0.5 text-xs font-medium text-[#5C564E]">
                      {r.cuisine} · {r.city}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      r.is_open
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {r.is_open ? 'Open' : 'Closed'}
                  </span>
                </div>

                {/* Safe plain-text rendering of description (never executed as instructions) */}
                <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[#8C847A]">
                  {r.description}
                </p>

                <div className="mt-auto pt-4">
                  <div className="flex items-center justify-between border-t border-[#F0E9DE] pt-3 text-xs">
                    <span className="inline-flex items-center gap-1 font-bold text-[#1F1D1A]">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {r.rating.toFixed(1)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#5C564E]">
                      <Clock className="h-3.5 w-3.5 text-[#EA580C]" />
                      {r.eta.total_minutes} min
                    </span>
                    <span className="font-semibold text-[#5C564E]">
                      From {formatInr(r.min_dish_price)}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-[#8C847A]">
                    <span>{formatPriceBand(r.price_band)} · {r.matching_dish_count} safe dish{r.matching_dish_count === 1 ? '' : 'es'}</span>
                    <span className="font-semibold text-[#EA580C] group-hover:underline">
                      View menu →
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
