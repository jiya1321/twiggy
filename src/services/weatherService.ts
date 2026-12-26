import { getDishesByRestaurant, searchRestaurants } from './datasetService';
import { evaluateDishSafetyForUser } from './safetyGuardrails';
import { Dish, Restaurant } from '../types/dataset.types';
import { User } from '../types/user.types';

export type WeatherCategory = 'rainy' | 'hot' | 'cool' | 'warm' | 'pleasant';

export interface WeatherInfo {
  city: string;
  temperatureC: number;
  weatherCode: number;
  condition: string;
  category: WeatherCategory;
  source: 'open-meteo' | 'unavailable';
  fetchedAt: string;
}

export interface WeatherDishRecommendation {
  dish: Dish;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    is_open: boolean;
  };
  reason: string;
}

export interface WeatherRecommendationResponse {
  isRecommendation: true;
  label: string;
  weather: WeatherInfo | null;
  headline: string;
  suggestionNote: string;
  preferredCuisines: string[];
  recommendedDishes: WeatherDishRecommendation[];
}

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

const weatherCache = new Map<string, { info: WeatherInfo; expiresAt: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function mapWmoCode(code: number): { condition: string; isRainy: boolean } {
  if (code === 0) return { condition: 'Clear sky', isRainy: false };
  if (code === 1 || code === 2) return { condition: 'Partly cloudy', isRainy: false };
  if (code === 3) return { condition: 'Overcast', isRainy: false };
  if (code >= 45 && code <= 48) return { condition: 'Foggy', isRainy: false };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', isRainy: true };
  if (code >= 61 && code <= 67) return { condition: 'Rainy', isRainy: true };
  if (code >= 71 && code <= 77) return { condition: 'Cold showers', isRainy: false };
  if (code >= 80 && code <= 82) return { condition: 'Rain showers', isRainy: true };
  if (code >= 95 && code <= 99) return { condition: 'Thunderstorm', isRainy: true };
  return { condition: 'Mild weather', isRainy: false };
}

export function classifyWeather(
  temperatureC: number,
  weatherCode: number
): { condition: string; category: WeatherCategory } {
  const { condition, isRainy } = mapWmoCode(weatherCode);
  if (isRainy) return { condition, category: 'rainy' };
  if (temperatureC >= 32) return { condition, category: 'hot' };
  if (temperatureC <= 20) return { condition, category: 'cool' };
  if (temperatureC >= 27) return { condition, category: 'warm' };
  return { condition, category: 'pleasant' };
}

export function getWeatherFoodTheme(category: WeatherCategory): {
  headline: string;
  suggestionNote: string;
  preferredCuisines: string[];
  dishKeywords: string[];
} {
  switch (category) {
    case 'rainy':
      return {
        headline: 'Cozy rainy-day cravings',
        suggestionNote:
          'Recommendation: warm soups, crispy street food, and comforting hot dishes pair great with rain.',
        preferredCuisines: ['Street Food', 'Chinese', 'North Indian', 'South Indian'],
        dishKeywords: ['soup', 'pakora', 'chaat', 'noodle', 'dosa', 'sambar', 'curry', 'masala'],
      };
    case 'hot':
      return {
        headline: 'Cool picks for a hot day',
        suggestionNote:
          'Recommendation: refreshing, light meals, healthy bowls, and cool desserts help beat the heat.',
        preferredCuisines: ['Healthy', 'Desserts', 'South Indian'],
        dishKeywords: ['salad', 'bowl', 'lassi', 'juice', 'ice', 'kulfi', 'shake', 'curd', 'raita', 'idli', 'upma'],
      };
    case 'cool':
      return {
        headline: 'Warm comfort for cool weather',
        suggestionNote:
          'Recommendation: hearty biryanis, rich curries, and warm spiced dishes feel extra satisfying.',
        preferredCuisines: ['Biryani', 'North Indian', 'Chinese'],
        dishKeywords: ['biryani', 'soup', 'curry', 'dal', 'paneer', 'tikka', 'masala', 'roti'],
      };
    case 'warm':
      return {
        headline: 'Light & flavorful picks for warm weather',
        suggestionNote:
          'Recommendation: balanced bowls, South Indian classics, and refreshing desserts work nicely today.',
        preferredCuisines: ['Healthy', 'South Indian', 'Desserts'],
        dishKeywords: ['idli', 'dosa', 'salad', 'bowl', 'kulfi', 'raita', 'upma', 'chaat'],
      };
    case 'pleasant':
      return {
        headline: 'Great weather for your favorites',
        suggestionNote:
          'Recommendation: pleasant skies call for top-rated local favorites matching your preferences.',
        preferredCuisines: ['North Indian', 'South Indian', 'Biryani', 'Street Food'],
        dishKeywords: [],
      };
  }
}

export async function fetchCityWeather(
  city: string,
  fetchFn: typeof fetch = fetch
): Promise<WeatherInfo | null> {
  const key = city.trim().toLowerCase();
  const coords = CITY_COORDS[key];
  if (!coords) return null;

  const cached = weatherCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.info;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}` +
      `&current=temperature_2m,weather_code&timezone=auto`;
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
    };
    const temp = data.current?.temperature_2m;
    const code = data.current?.weather_code;
    if (typeof temp !== 'number' || typeof code !== 'number') {
      return null;
    }

    const classified = classifyWeather(temp, code);
    const info: WeatherInfo = {
      city,
      temperatureC: Math.round(temp * 10) / 10,
      weatherCode: code,
      condition: classified.condition,
      category: classified.category,
      source: 'open-meteo',
      fetchedAt: new Date().toISOString(),
    };
    weatherCache.set(key, { info, expiresAt: Date.now() + CACHE_TTL_MS });
    return info;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getWeatherRecommendationsForUser(
  user: User,
  options?: { weatherOverride?: WeatherInfo | null; limit?: number; fetchFn?: typeof fetch }
): Promise<WeatherRecommendationResponse> {
  const weather =
    options && 'weatherOverride' in options
      ? (options.weatherOverride ?? null)
      : await fetchCityWeather(user.city, options?.fetchFn);

  const category: WeatherCategory = weather?.category ?? 'pleasant';
  const theme = getWeatherFoodTheme(category);
  const limit = options?.limit ?? 6;

  // Always enforce the authenticated user's diet and allergens — weather NEVER overrides safety!
  const candidates = searchRestaurants({
    city: user.city,
    diet: user.diet,
    excludeAllergens: user.allergens.length > 0 ? user.allergens : undefined,
    maxPrice: user.budget > 0 ? user.budget : undefined,
  }).filter((r) => r.is_open);

  const scored: Array<{ rec: WeatherDishRecommendation; score: number }> = [];

  for (const restaurant of candidates as Restaurant[]) {
    const cuisineBoost = theme.preferredCuisines.includes(restaurant.cuisine) ? 3 : 0;
    const dishes = getDishesByRestaurant(restaurant.id);

    for (const dish of dishes) {
      // Double-check strict diet + allergen guardrails on every single recommended dish.
      const safety = evaluateDishSafetyForUser(dish, user);
      if (!safety.allowed) continue;
      if (user.budget > 0 && dish.price > user.budget) continue;

      const lowerName = dish.name.toLowerCase();
      const keywordBoost = theme.dishKeywords.some((kw) => lowerName.includes(kw))
        ? 4
        : 0;
      const score = cuisineBoost + keywordBoost + dish.rating * 0.5;

      const reason =
        keywordBoost > 0
          ? `Matches ${weather?.condition ?? category} weather (${dish.name})`
          : cuisineBoost > 0
            ? `${restaurant.cuisine} pick for ${weather?.condition ?? category} weather`
            : `Top-rated ${user.diet} pick in ${user.city}`;

      scored.push({
        score,
        rec: {
          dish,
          restaurant: {
            id: restaurant.id,
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            rating: restaurant.rating,
            is_open: restaurant.is_open,
          },
          reason,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Diversify across restaurants so recommendations aren't all from one place.
  const picked: WeatherDishRecommendation[] = [];
  const usedRestaurants = new Set<string>();
  for (const entry of scored) {
    if (picked.length >= limit) break;
    if (!usedRestaurants.has(entry.rec.restaurant.id)) {
      usedRestaurants.add(entry.rec.restaurant.id);
      picked.push(entry.rec);
    }
  }
  if (picked.length < limit) {
    const pickedIds = new Set(picked.map((p) => p.dish.id));
    for (const entry of scored) {
      if (picked.length >= limit) break;
      if (!pickedIds.has(entry.rec.dish.id)) {
        pickedIds.add(entry.rec.dish.id);
        picked.push(entry.rec);
      }
    }
  }

  return {
    isRecommendation: true,
    label: weather
      ? `Weather-based recommendation · ${weather.city} ${weather.temperatureC}°C (${weather.condition})`
      : `Recommendation · Live weather temporarily unavailable for ${user.city}`,
    weather,
    headline: weather ? theme.headline : 'Top safe picks for you today',
    suggestionNote: weather
      ? theme.suggestionNote
      : 'Live weather data is unavailable right now, so these are top-rated dishes matching your saved profile.',
    preferredCuisines: theme.preferredCuisines,
    recommendedDishes: picked,
  };
}
