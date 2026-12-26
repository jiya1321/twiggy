import { RestaurantSummary } from './commerce.types';
import { VegType } from './dataset.types';

export type GroupOrderStatus = 'OPEN' | 'PLACED' | 'CANCELLED';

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
  status: GroupOrderStatus;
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
