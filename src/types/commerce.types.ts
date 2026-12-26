import { Dish, Restaurant, VegType } from './dataset.types';
import { Diet } from './user.types';

export interface LocationCoords {
  lat: number;
  lng: number;
}

export interface EtaEstimate {
  prep_minutes: number;
  travel_minutes: number;
  total_minutes: number;
  travel_time_source: 'coordinates' | 'default';
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
}

export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  diet?: Diet;
  maxPrice?: number;
  minRating?: number;
  maxEta?: number;
  userLocation?: LocationCoords;
  excludeAllergens?: string[];
}

export interface RestaurantSearchResult extends Restaurant {
  eta: EtaEstimate;
  matching_dish_count: number;
  min_dish_price: number;
}

export interface MenuResponse {
  restaurant: RestaurantSummary;
  count: number;
  dishes: Dish[];
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant: RestaurantSummary | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  updated_at: string;
}

export interface OrderPreview {
  confirmation_id: string;
  restaurant: RestaurantSummary;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  tax_rate: number;
  taxes: number;
  total: number;
  eta: EtaEstimate;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  high_value_confirmation_id?: string;
  high_value_expires_at?: string;
  created_at: string;
  expires_at: string;
}

export const ORDER_PROGRESSION = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export type OrderStatus = (typeof ORDER_PROGRESSION)[number] | 'CANCELLED';

export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  timestamp: string;
}

export interface Order {
  order_id: string;
  user_id: string;
  confirmation_id: string;
  restaurant: RestaurantSummary;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  tax_rate: number;
  taxes: number;
  total: number;
  eta: EtaEstimate;
  status: OrderStatus;
  can_cancel: boolean;
  status_history: OrderStatusHistoryEntry[];
  created_at: string;
  updated_at: string;
  cancelled_at?: string;
}
