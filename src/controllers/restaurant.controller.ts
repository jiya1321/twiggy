import { Request, Response } from 'express';
import {
  getAllRestaurants,
  getMenu,
  getRestaurantById,
  searchRestaurants,
} from '../services/datasetService';
import {
  filterDishesForUser,
  resolveEffectiveDiet,
} from '../services/safetyGuardrails';
import { LocationCoords } from '../types/commerce.types';
import { DIET_OPTIONS, Diet } from '../types/user.types';
import { sendCommerceError } from '../utils/errors';

// Safely read an optional string query parameter (Express 5 allows arrays/objects).
function parseQueryParam(value: unknown): { value?: string; invalid: boolean } {
  if (value === undefined) {
    return { value: undefined, invalid: false };
  }
  if (typeof value !== 'string') {
    return { value: undefined, invalid: true };
  }
  const trimmed = value.trim();
  return { value: trimmed.length > 0 ? trimmed : undefined, invalid: false };
}

function parseNumberQueryParam(
  raw: unknown,
  label: string,
  opts?: { min?: number; max?: number; positive?: boolean }
): { value?: number; error?: string } {
  const parsedStr = parseQueryParam(raw);
  if (parsedStr.invalid) {
    return { error: `"${label}" must be a single numeric value.` };
  }
  if (parsedStr.value === undefined) {
    return {};
  }

  const num = Number(parsedStr.value);
  if (!Number.isFinite(num)) {
    return { error: `"${label}" must be a valid number.` };
  }
  if (opts?.positive && num <= 0) {
    return { error: `"${label}" must be a positive number.` };
  }
  if (opts?.min !== undefined && num < opts.min) {
    return { error: `"${label}" must be at least ${opts.min}.` };
  }
  if (opts?.max !== undefined && num > opts.max) {
    return { error: `"${label}" must be at most ${opts.max}.` };
  }

  return { value: num };
}

// GET /api/restaurants/search?city=&cuisine=&diet=&maxPrice=&minRating=&maxEta=&lat=&lng=
export function searchRestaurantsHandler(req: Request, res: Response): void {
  const errors: string[] = [];

  const cityParam = parseQueryParam(req.query.city);
  if (cityParam.invalid) errors.push('"city" must be a single string value.');

  const cuisineParam = parseQueryParam(req.query.cuisine);
  if (cuisineParam.invalid) errors.push('"cuisine" must be a single string value.');

  const dietParam = parseQueryParam(req.query.diet);
  let diet: Diet | undefined;
  if (dietParam.invalid) {
    errors.push('"diet" must be a single string value.');
  } else if (dietParam.value !== undefined) {
    const lowerDiet = dietParam.value.toLowerCase();
    if (!(DIET_OPTIONS as readonly string[]).includes(lowerDiet)) {
      errors.push(`"diet" must be one of: ${DIET_OPTIONS.join(', ')}.`);
    } else {
      diet = lowerDiet as Diet;
    }
  }

  const maxPrice = parseNumberQueryParam(req.query.maxPrice, 'maxPrice', { positive: true });
  if (maxPrice.error) errors.push(maxPrice.error);

  const minRating = parseNumberQueryParam(req.query.minRating, 'minRating', { min: 0, max: 5 });
  if (minRating.error) errors.push(minRating.error);

  const maxEta = parseNumberQueryParam(req.query.maxEta, 'maxEta', { positive: true });
  if (maxEta.error) errors.push(maxEta.error);

  const latParam = parseNumberQueryParam(req.query.lat, 'lat', { min: -90, max: 90 });
  if (latParam.error) errors.push(latParam.error);

  const lngParam = parseNumberQueryParam(req.query.lng, 'lng', { min: -180, max: 180 });
  if (lngParam.error) errors.push(lngParam.error);

  let userLocation: LocationCoords | undefined;
  if ((latParam.value !== undefined) !== (lngParam.value !== undefined)) {
    errors.push('Provide both "lat" and "lng" together, or omit both.');
  } else if (latParam.value !== undefined && lngParam.value !== undefined) {
    userLocation = { lat: latParam.value, lng: lngParam.value };
  }

  const allergensParam = parseQueryParam(req.query.allergens);
  let queryAllergens: string[] = [];
  if (allergensParam.invalid) {
    errors.push('"allergens" must be a single comma-separated string value.');
  } else if (allergensParam.value) {
    queryAllergens = allergensParam.value
      .split(',')
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
  }

  if (errors.length > 0) {
    res.status(400).json({
      error: 'Invalid search filters',
      message: 'One or more search query parameters are invalid.',
      details: errors,
    });
    return;
  }

  let effectiveDiet: Diet | undefined = diet;
  const excludeAllergensSet = new Set<string>(queryAllergens);

  if (req.user) {
    try {
      effectiveDiet = resolveEffectiveDiet(req.user.diet, diet);
    } catch (err) {
      sendCommerceError(res, err);
      return;
    }
    for (const allergen of req.user.allergens) {
      excludeAllergensSet.add(allergen);
    }
  }

  const excludeAllergens = Array.from(excludeAllergensSet);

  const results = searchRestaurants({
    city: cityParam.value,
    cuisine: cuisineParam.value,
    diet: effectiveDiet,
    maxPrice: maxPrice.value,
    minRating: minRating.value,
    maxEta: maxEta.value,
    userLocation,
    excludeAllergens: excludeAllergens.length > 0 ? excludeAllergens : undefined,
  });

  res.status(200).json({
    count: results.length,
    filters: {
      ...(cityParam.value ? { city: cityParam.value } : {}),
      ...(cuisineParam.value ? { cuisine: cuisineParam.value } : {}),
      ...(effectiveDiet ? { diet: effectiveDiet } : {}),
      ...(maxPrice.value !== undefined ? { maxPrice: maxPrice.value } : {}),
      ...(minRating.value !== undefined ? { minRating: minRating.value } : {}),
      ...(maxEta.value !== undefined ? { maxEta: maxEta.value } : {}),
      ...(excludeAllergens.length > 0 ? { excludeAllergens } : {}),
      ...(userLocation ? { userLocation } : {}),
    },
    restaurants: results,
  });
}

// GET /api/restaurants?city=Bengaluru&cuisine=South%20Indian
export function listRestaurants(req: Request, res: Response): void {
  const cityParam = parseQueryParam(req.query.city);
  const cuisineParam = parseQueryParam(req.query.cuisine);

  if (cityParam.invalid || cuisineParam.invalid) {
    res.status(400).json({
      error: 'Invalid query parameter',
      message: 'Both "city" and "cuisine" must be single string values.',
    });
    return;
  }

  const restaurants = getAllRestaurants({
    city: cityParam.value,
    cuisine: cuisineParam.value,
  });

  res.status(200).json({
    count: restaurants.length,
    filters: {
      ...(cityParam.value ? { city: cityParam.value } : {}),
      ...(cuisineParam.value ? { cuisine: cuisineParam.value } : {}),
    },
    restaurants,
  });
}

// GET /api/restaurants/:id
export function getRestaurant(req: Request<{ id: string }>, res: Response): void {
  const id = req.params.id.trim();

  if (!id) {
    res.status(400).json({
      error: 'Invalid restaurant ID',
      message: 'Restaurant ID must not be empty.',
    });
    return;
  }

  const restaurant = getRestaurantById(id);

  if (!restaurant) {
    res.status(404).json({
      error: 'Restaurant not found',
      message: `No restaurant found with id "${id}".`,
    });
    return;
  }

  res.status(200).json(restaurant);
}

// GET /api/restaurants/:id/menu
export function getRestaurantMenu(req: Request<{ id: string }>, res: Response): void {
  const id = req.params.id.trim();

  if (!id) {
    res.status(400).json({
      error: 'Invalid restaurant ID',
      message: 'Restaurant ID must not be empty.',
    });
    return;
  }

  const menu = getMenu(id);

  if (!menu) {
    res.status(404).json({
      error: 'Restaurant not found',
      message: `No restaurant found with id "${id}".`,
    });
    return;
  }

  if (req.user) {
    const safeDishes = filterDishesForUser(menu.dishes, req.user);
    res.status(200).json({
      ...menu,
      count: safeDishes.length,
      total_dishes: menu.count,
      filtered_for_diet: req.user.diet,
      dishes: safeDishes,
    });
    return;
  }

  res.status(200).json(menu);
}
