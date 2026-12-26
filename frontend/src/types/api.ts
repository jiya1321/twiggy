export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';

export interface UserProfile {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
}

export interface User extends UserProfile {
  id: string;
  name?: string;
  email?: string;
  profileCompleted?: boolean;
  createdAt: string;
}

export interface AuthTokenResponse {
  token: string;
  tokenType: 'Bearer';
  user: User;
}

export interface HealthResponse {
  status: string;
  service: string;
  dataset: {
    total_restaurants: number;
    unique_restaurants: number;
    total_dishes: number;
    unique_dishes: number;
    cities: string[];
    cuisines: string[];
    is_valid: boolean;
  };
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

export interface RestaurantSearchResult extends Restaurant {
  eta: EtaEstimate;
  matching_dish_count: number;
  min_dish_price: number;
}

export interface RestaurantSearchResponse {
  count: number;
  filters: Record<string, unknown>;
  restaurants: RestaurantSearchResult[];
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

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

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

export interface ReorderAddedItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  previous_unit_price: number;
  price_changed: boolean;
}

export interface ReorderSkippedItem {
  dish_id: string;
  name: string;
  quantity: number;
  reason: string;
}

export interface ReorderResult {
  order_id: string;
  restaurant: RestaurantSummary;
  cart: Cart;
  added_items: ReorderAddedItem[];
  skipped_items: ReorderSkippedItem[];
  price_changes: boolean;
}

export type ToolExecutionStatus = 'running' | 'success' | 'failed' | 'blocked';

export interface GenieToolCallTrace {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  inputSummary?: string;
  status?: ToolExecutionStatus;
  ok: boolean;
  blockedByGuardrail?: boolean;
  durationMs?: number;
  result: unknown;
}

export type GenieStreamEvent =
  | { type: 'meta'; conversationId: string }
  | { type: 'status'; message: string }
  | {
      type: 'tool_start';
      toolCall: {
        id: string;
        name: string;
        args: Record<string, unknown>;
        inputSummary: string;
        status: 'running';
      };
    }
  | { type: 'tool_end'; toolCall: GenieToolCallTrace }
  | { type: 'done'; payload: GenieChatResponse }
  | { type: 'error'; error: string; message: string; statusCode?: number };

export interface GenieChatResponse {
  conversationId: string;
  reply: string;
  toolCalls: GenieToolCallTrace[];
  language?: 'en' | 'hinglish' | 'hi';
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

export interface ConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserMemorySummary {
  userId: string;
  lastOrder?: {
    orderId: string;
    restaurantId: string;
    restaurantName: string;
    items: Array<{ dishId: string; name: string; quantity: number; unitPrice: number }>;
    total: number;
    orderedAt: string;
  };
  recentCuisines: string[];
  updatedAt: string;
}

export interface WeatherInfo {
  city: string;
  temperatureC: number;
  weatherCode: number;
  condition: string;
  category: 'rainy' | 'hot' | 'cool' | 'warm' | 'pleasant';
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

export interface GroupParticipant {
  user_id: string;
  name: string;
  joined_at: string;
}

export interface GroupCartItem {
  item_id: string;
  dish_id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  added_by: {
    user_id: string;
    name: string;
  };
  added_at: string;
}

export interface GroupOrder {
  group_id: string;
  invite_code: string;
  title: string;
  owner_id: string;
  owner_name: string;
  restaurant: RestaurantSummary;
  status: 'OPEN' | 'PLACED' | 'CANCELLED';
  participants: GroupParticipant[];
  items: GroupCartItem[];
  subtotal: number;
  delivery_fee: number;
  tax_rate: number;
  taxes: number;
  total: number;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  order_id?: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  timestamp: string;
  toolCalls?: GenieToolCallTrace[];
  errorCode?: string;
}

export interface ConversationRecord {
  id: string;
  serverConversationId?: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: string;
}

export type AppView = 'chat' | 'explore' | 'menu' | 'orders' | 'groups' | 'profile';

export const ALL_ALLERGENS = [
  'gluten',
  'tree_nut',
  'peanut',
  'soy',
  'dairy',
  'egg',
  'shellfish',
] as const;

export const DEFAULT_CITIES = [
  'Bengaluru',
  'Chennai',
  'Delhi',
  'Hyderabad',
  'Mumbai',
  'Pune',
] as const;
