import fs from 'fs';
import path from 'path';
import {
  MenuResponse,
  RestaurantSearchFilters,
  RestaurantSearchResult,
} from '../types/commerce.types';
import {
  DatasetSummary,
  Dish,
  Restaurant,
  RestaurantFilters,
} from '../types/dataset.types';
import { Diet } from '../types/user.types';
import { calculateEta, estimateTravelMinutes } from './etaService';
import { dishMatchesDiet, findAllergenConflicts } from './safetyGuardrails';

const EXPECTED_RESTAURANT_COUNT = 120;
const EXPECTED_DISH_COUNT = 3000;
const EXPECTED_DISHES_PER_RESTAURANT = 25;

// Resolve dataset folder relative to this file so it works regardless of terminal cwd.
// Works both in dev (src/services -> ../../dataset) and build (dist/services -> ../../dataset).
const DATASET_DIR = path.resolve(__dirname, '..', '..', 'dataset');
const RESTAURANTS_PATH = path.join(DATASET_DIR, 'restaurants.json');
const DISHES_PATH = path.join(DATASET_DIR, 'dishes.json');

function loadJsonArray<T>(filePath: string): T[] {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);

  if (!Array.isArray(parsed)) {
    throw new Error(`Expected JSON array in ${filePath}`);
  }

  return parsed as T[];
}

// Load dataset once into memory and build fast lookup maps (original IDs & data untouched).
const restaurants: Restaurant[] = loadJsonArray<Restaurant>(RESTAURANTS_PATH);
const dishes: Dish[] = loadJsonArray<Dish>(DISHES_PATH);

const restaurantById = new Map<string, Restaurant>();
for (const restaurant of restaurants) {
  restaurantById.set(restaurant.id, restaurant);
}

const dishById = new Map<string, Dish>();
const dishesByRestaurantId = new Map<string, Dish[]>();

for (const dish of dishes) {
  dishById.set(dish.id, dish);

  const list = dishesByRestaurantId.get(dish.restaurant_id);
  if (list) {
    list.push(dish);
  } else {
    dishesByRestaurantId.set(dish.restaurant_id, [dish]);
  }
}

export function getDatasetSummary(): DatasetSummary {
  const orphanedDishes = dishes.filter(
    (dish) => !restaurantById.has(dish.restaurant_id)
  );

  const restaurantsWithout25Dishes = restaurants.filter((restaurant) => {
    const menu = dishesByRestaurantId.get(restaurant.id) ?? [];
    return menu.length !== EXPECTED_DISHES_PER_RESTAURANT;
  });

  const cities = Array.from(new Set(restaurants.map((r) => r.city))).sort();
  const cuisines = Array.from(new Set(restaurants.map((r) => r.cuisine))).sort();

  const isValid =
    restaurants.length === EXPECTED_RESTAURANT_COUNT &&
    restaurantById.size === EXPECTED_RESTAURANT_COUNT &&
    dishes.length === EXPECTED_DISH_COUNT &&
    dishById.size === EXPECTED_DISH_COUNT &&
    orphanedDishes.length === 0 &&
    restaurantsWithout25Dishes.length === 0;

  return {
    total_restaurants: restaurants.length,
    unique_restaurants: restaurantById.size,
    total_dishes: dishes.length,
    unique_dishes: dishById.size,
    orphaned_dishes: orphanedDishes.length,
    restaurants_without_25_dishes: restaurantsWithout25Dishes.length,
    cities,
    cuisines,
    is_valid: isValid,
  };
}

export function validateDataset(): DatasetSummary {
  const summary = getDatasetSummary();
  const errors: string[] = [];

  if (summary.total_restaurants !== EXPECTED_RESTAURANT_COUNT) {
    errors.push(
      `Expected ${EXPECTED_RESTAURANT_COUNT} restaurants, found ${summary.total_restaurants}`
    );
  }
  if (summary.unique_restaurants !== EXPECTED_RESTAURANT_COUNT) {
    errors.push(
      `Expected ${EXPECTED_RESTAURANT_COUNT} unique restaurant IDs, found ${summary.unique_restaurants}`
    );
  }
  if (summary.total_dishes !== EXPECTED_DISH_COUNT) {
    errors.push(
      `Expected ${EXPECTED_DISH_COUNT} dishes, found ${summary.total_dishes}`
    );
  }
  if (summary.unique_dishes !== EXPECTED_DISH_COUNT) {
    errors.push(
      `Expected ${EXPECTED_DISH_COUNT} unique dish IDs, found ${summary.unique_dishes}`
    );
  }
  if (summary.orphaned_dishes > 0) {
    errors.push(
      `Found ${summary.orphaned_dishes} dishes referencing a non-existent restaurant_id`
    );
  }
  if (summary.restaurants_without_25_dishes > 0) {
    errors.push(
      `Found ${summary.restaurants_without_25_dishes} restaurants that do not have exactly ${EXPECTED_DISHES_PER_RESTAURANT} dishes`
    );
  }

  if (errors.length > 0) {
    throw new Error(`Dataset validation failed:\n- ${errors.join('\n- ')}`);
  }

  return summary;
}

// Validate immediately when the service loads so invalid data fails loudly.
validateDataset();

export function getAllRestaurants(filters?: RestaurantFilters): Restaurant[] {
  let result = restaurants;

  if (filters?.city) {
    const cityQuery = filters.city.trim().toLowerCase();
    result = result.filter((r) => r.city.toLowerCase() === cityQuery);
  }

  if (filters?.cuisine) {
    const cuisineQuery = filters.cuisine.trim().toLowerCase();
    result = result.filter((r) => r.cuisine.toLowerCase() === cuisineQuery);
  }

  return [...result];
}

export function getRestaurantById(id: string): Restaurant | undefined {
  return restaurantById.get(id);
}

export function getAllDishes(): Dish[] {
  return [...dishes];
}

export function getDishById(id: string): Dish | undefined {
  return dishById.get(id);
}

export function getDishesByRestaurant(restaurantId: string): Dish[] {
  const menu = dishesByRestaurantId.get(restaurantId);
  return menu ? [...menu] : [];
}

export function getMenu(restaurantId: string): MenuResponse | undefined {
  const restaurant = restaurantById.get(restaurantId);
  if (!restaurant) {
    return undefined;
  }

  const dishesForRestaurant = getDishesByRestaurant(restaurantId);
  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.is_open,
    },
    count: dishesForRestaurant.length,
    dishes: dishesForRestaurant,
  };
}

export function searchRestaurants(
  filters: RestaurantSearchFilters = {}
): RestaurantSearchResult[] {
  let candidates = restaurants;

  if (filters.city) {
    const cityQuery = filters.city.trim().toLowerCase();
    candidates = candidates.filter((r) => r.city.toLowerCase() === cityQuery);
  }

  if (filters.cuisine) {
    const cuisineQuery = filters.cuisine.trim().toLowerCase();
    candidates = candidates.filter((r) => r.cuisine.toLowerCase() === cuisineQuery);
  }

  if (filters.minRating !== undefined) {
    candidates = candidates.filter((r) => r.rating >= filters.minRating!);
  }

  const results: RestaurantSearchResult[] = [];

  for (const restaurant of candidates) {
    const menu = dishesByRestaurantId.get(restaurant.id) ?? [];
    const travel = estimateTravelMinutes(restaurant, filters.userLocation);

    const matchingDishes = menu.filter((dish) => {
      if (filters.diet && !dishMatchesDiet(dish, filters.diet)) {
        return false;
      }
      if (filters.excludeAllergens && filters.excludeAllergens.length > 0) {
        const allergenCheck = findAllergenConflicts(dish, filters.excludeAllergens);
        if (allergenCheck.unknownAllergenData || allergenCheck.conflicts.length > 0) {
          return false;
        }
      }
      if (filters.maxPrice !== undefined && dish.price > filters.maxPrice) {
        return false;
      }
      if (
        filters.maxEta !== undefined &&
        dish.prep_minutes + travel.travel_minutes > filters.maxEta
      ) {
        return false;
      }
      return true;
    });

    if (matchingDishes.length === 0) {
      continue;
    }

    const minPrep = Math.min(...matchingDishes.map((d) => d.prep_minutes));
    const minDishPrice = Math.min(...matchingDishes.map((d) => d.price));
    const eta = calculateEta(restaurant, minPrep, filters.userLocation);

    results.push({
      ...restaurant,
      eta,
      matching_dish_count: matchingDishes.length,
      min_dish_price: minDishPrice,
    });
  }

  // Sort highest-rated first, then fastest ETA.
  return results.sort((a, b) => {
    if (b.rating !== a.rating) {
      return b.rating - a.rating;
    }
    return a.eta.total_minutes - b.eta.total_minutes;
  });
}
