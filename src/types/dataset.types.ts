export type VegType = 'veg' | 'egg' | 'nonveg';

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface RestaurantFilters {
  city?: string;
  cuisine?: string;
}

export interface DatasetSummary {
  total_restaurants: number;
  unique_restaurants: number;
  total_dishes: number;
  unique_dishes: number;
  orphaned_dishes: number;
  restaurants_without_25_dishes: number;
  cities: string[];
  cuisines: string[];
  is_valid: boolean;
}
