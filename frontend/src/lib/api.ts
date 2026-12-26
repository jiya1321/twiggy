import type {
  AuthTokenResponse,
  Cart,
  ChatMessage,
  ConversationSummary,
  Diet,
  GenieChatResponse,
  GenieStreamEvent,
  GroupOrder,
  HealthResponse,
  MenuResponse,
  Order,
  OrderPreview,
  ReorderResult,
  Restaurant,
  RestaurantSearchResponse,
  User,
  UserMemorySummary,
  UserProfile,
  WeatherRecommendationResponse,
} from '../types/api';

// Prefer same-origin relative URLs in single-link / proxied deployments so both
// http://localhost:5000 and http://localhost:5173 work without hard-coded hosts.
const rawEnvBase = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
const isSameOriginOrLocal =
  rawEnvBase === '' ||
  (typeof window !== 'undefined' && rawEnvBase === window.location.origin) ||
  rawEnvBase === 'http://localhost:5000';
const BASE_URL =
  typeof window !== 'undefined' && !import.meta.env.DEV && isSameOriginOrLocal
    ? ''
    : rawEnvBase;

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: string[];

  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      'Network error',
      `Could not reach the backend at ${BASE_URL}. Make sure the server is running.`
    );
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON response fallback
  }

  if (!res.ok) {
    const errRecord =
      data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    const code =
      typeof errRecord.error === 'string' ? errRecord.error : `HTTP ${res.status}`;
    const message =
      typeof errRecord.message === 'string'
        ? errRecord.message
        : `Request failed with status ${res.status}.`;
    const details = Array.isArray(errRecord.details)
      ? errRecord.details.map(String)
      : undefined;
    throw new ApiError(res.status, code, message, details);
  }

  return data as T;
}

export const api = {
  baseUrl: BASE_URL,

  getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/api/health');
  },

  createEvalToken(profile: UserProfile): Promise<AuthTokenResponse> {
    return request<AuthTokenResponse>('/api/eval/token', {
      method: 'POST',
      body: { profile },
    });
  },

  signup(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthTokenResponse> {
    return request<AuthTokenResponse>('/api/auth/signup', {
      method: 'POST',
      body: input,
    });
  },

  login(input: { email: string; password: string }): Promise<AuthTokenResponse> {
    return request<AuthTokenResponse>('/api/auth/login', {
      method: 'POST',
      body: input,
    });
  },

  logout(token: string): Promise<{ ok: boolean; message: string }> {
    return request<{ ok: boolean; message: string }>('/api/auth/logout', {
      method: 'POST',
      token,
    });
  },

  updateProfile(
    token: string,
    profile: UserProfile & { name?: string }
  ): Promise<User> {
    return request<User>('/api/me/profile', {
      method: 'PATCH',
      token,
      body: profile,
    });
  },

  getMe(token: string): Promise<User> {
    return request<User>('/api/me', { token });
  },

  searchRestaurants(
    params: {
      city?: string;
      cuisine?: string;
      diet?: Diet | '';
      maxPrice?: number;
      minRating?: number;
      maxEta?: number;
    },
    token?: string | null
  ): Promise<RestaurantSearchResponse> {
    const query = new URLSearchParams();
    if (params.city) query.set('city', params.city);
    if (params.cuisine) query.set('cuisine', params.cuisine);
    if (params.diet) query.set('diet', params.diet);
    if (params.maxPrice !== undefined && params.maxPrice > 0) {
      query.set('maxPrice', String(params.maxPrice));
    }
    if (params.minRating !== undefined && params.minRating > 0) {
      query.set('minRating', String(params.minRating));
    }
    if (params.maxEta !== undefined && params.maxEta > 0) {
      query.set('maxEta', String(params.maxEta));
    }
    const qs = query.toString();
    return request<RestaurantSearchResponse>(
      `/api/restaurants/search${qs ? `?${qs}` : ''}`,
      { token }
    );
  },

  getRestaurant(id: string): Promise<Restaurant> {
    return request<Restaurant>(`/api/restaurants/${encodeURIComponent(id)}`);
  },

  getMenu(restaurantId: string, token?: string | null): Promise<MenuResponse> {
    return request<MenuResponse>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`,
      { token }
    );
  },

  getCart(token: string): Promise<Cart> {
    return request<Cart>('/api/cart', { token });
  },

  addToCart(token: string, dishId: string, quantity: number): Promise<Cart> {
    return request<Cart>('/api/cart/items', {
      method: 'POST',
      token,
      body: { dishId, quantity },
    });
  },

  updateCartItem(token: string, dishId: string, quantity: number): Promise<Cart> {
    return request<Cart>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      token,
      body: { quantity },
    });
  },

  removeCartItem(token: string, dishId: string): Promise<Cart> {
    return request<Cart>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'DELETE',
      token,
    });
  },

  clearCart(token: string): Promise<Cart> {
    return request<Cart>('/api/cart', { method: 'DELETE', token });
  },

  previewOrder(token: string): Promise<OrderPreview> {
    return request<OrderPreview>('/api/orders/preview', {
      method: 'POST',
      token,
      body: {},
    });
  },

  placeOrder(
    token: string,
    confirmationId: string,
    highValueConfirmationId?: string
  ): Promise<Order> {
    return request<Order>('/api/orders', {
      method: 'POST',
      token,
      body: {
        confirmationId,
        ...(highValueConfirmationId ? { highValueConfirmationId } : {}),
      },
    });
  },

  listOrders(token: string): Promise<{ count: number; orders: Order[] }> {
    return request<{ count: number; orders: Order[] }>('/api/orders', { token });
  },

  trackOrder(token: string, orderId: string): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}`, { token });
  },

  cancelOrder(token: string, orderId: string): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      token,
    });
  },

  reorderOrder(
    token: string,
    orderId: string,
    replaceCart = false
  ): Promise<ReorderResult> {
    return request<ReorderResult>(`/api/orders/${encodeURIComponent(orderId)}/reorder`, {
      method: 'POST',
      token,
      body: { replaceCart },
    });
  },

  genieChat(
    token: string,
    message: string,
    conversationId?: string
  ): Promise<GenieChatResponse> {
    return request<GenieChatResponse>('/api/genie/chat', {
      method: 'POST',
      token,
      body: {
        message,
        ...(conversationId ? { conversationId } : {}),
      },
    });
  },

  async genieChatStream(
    token: string,
    message: string,
    conversationId: string | undefined,
    onEvent: (event: GenieStreamEvent) => void
  ): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}/api/genie/chat/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          message,
          ...(conversationId ? { conversationId } : {}),
        }),
      });
    } catch {
      throw new ApiError(
        0,
        'Network error',
        `Could not reach the backend at ${BASE_URL}.`
      );
    }

    if (!res.ok) {
      let data: Record<string, unknown> = {};
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        // ignore
      }
      throw new ApiError(
        res.status,
        typeof data.error === 'string' ? data.error : `HTTP ${res.status}`,
        typeof data.message === 'string' ? data.message : 'Streaming request failed.'
      );
    }

    if (!res.body) {
      throw new ApiError(500, 'Stream error', 'Browser did not receive a readable stream.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const line = chunk
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const event = JSON.parse(jsonStr) as GenieStreamEvent;
          onEvent(event);
        } catch {
          // Skip malformed SSE event chunks
        }
      }
    }
  },

  listConversations(
    token: string
  ): Promise<{ count: number; conversations: ConversationSummary[] }> {
    return request<{ count: number; conversations: ConversationSummary[] }>(
      '/api/genie/conversations',
      { token }
    );
  },

  getConversation(
    token: string,
    conversationId: string
  ): Promise<{ id: string; title: string; messages: ChatMessage[]; createdAt: string; updatedAt: string }> {
    return request<{
      id: string;
      title: string;
      messages: ChatMessage[];
      createdAt: string;
      updatedAt: string;
    }>(`/api/genie/conversations/${encodeURIComponent(conversationId)}`, { token });
  },

  deleteConversation(token: string, conversationId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/api/genie/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE', token }
    );
  },

  getMemory(
    token: string
  ): Promise<{ profile: Partial<User>; memory: UserMemorySummary | null }> {
    return request<{ profile: Partial<User>; memory: UserMemorySummary | null }>(
      '/api/genie/memory',
      { token }
    );
  },

  getWeatherRecommendations(token: string): Promise<WeatherRecommendationResponse> {
    return request<WeatherRecommendationResponse>('/api/weather/recommendations', {
      token,
    });
  },

  listGroups(token: string): Promise<{ count: number; groups: GroupOrder[] }> {
    return request<{ count: number; groups: GroupOrder[] }>('/api/groups', { token });
  },

  createGroup(
    token: string,
    input: { restaurantId: string; title?: string }
  ): Promise<GroupOrder> {
    return request<GroupOrder>('/api/groups', {
      method: 'POST',
      token,
      body: input,
    });
  },

  getGroup(token: string, groupId: string): Promise<GroupOrder> {
    return request<GroupOrder>(`/api/groups/${encodeURIComponent(groupId)}`, { token });
  },

  joinGroup(token: string, inviteCode: string): Promise<GroupOrder> {
    return request<GroupOrder>('/api/groups/join', {
      method: 'POST',
      token,
      body: { inviteCode },
    });
  },

  addGroupItem(
    token: string,
    groupId: string,
    dishId: string,
    quantity: number
  ): Promise<GroupOrder> {
    return request<GroupOrder>(`/api/groups/${encodeURIComponent(groupId)}/items`, {
      method: 'POST',
      token,
      body: { dishId, quantity },
    });
  },

  removeGroupItem(
    token: string,
    groupId: string,
    itemId: string
  ): Promise<GroupOrder> {
    return request<GroupOrder>(
      `/api/groups/${encodeURIComponent(groupId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE', token }
    );
  },

  placeGroupOrder(
    token: string,
    groupId: string,
    options: { confirmed: boolean; highValueConfirmed?: boolean }
  ): Promise<{ group: GroupOrder; order: Order }> {
    return request<{ group: GroupOrder; order: Order }>(
      `/api/groups/${encodeURIComponent(groupId)}/place`,
      {
        method: 'POST',
        token,
        body: options,
      }
    );
  },
};
