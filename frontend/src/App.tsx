import { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  LogOut,
  Menu,
  MessageSquarePlus,
  MessageSquareText,
  Package,
  ShoppingBag,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { api, ApiError } from './lib/api';
import {
  clearStoredSession,
  loadStoredSession,
  saveStoredConversations,
  saveStoredOrderIds,
  saveStoredSession,
} from './lib/session';
import type {
  AppView,
  Cart,
  ChatMessage,
  ConversationRecord,
  Dish,
  GenieToolCallTrace,
  Order,
  OrderPreview,
  User,
  UserMemorySummary,
  UserProfile,
  WeatherRecommendationResponse,
} from './types/api';
import { Logo } from './components/Logo';
import { AuthScreen } from './components/AuthScreen';
import { ProfileSetupScreen } from './components/ProfileSetupScreen';
import { ChatView } from './components/ChatView';
import { CartSidebar } from './components/CartSidebar';
import { OrderPreviewModal } from './components/OrderPreviewModal';
import { RestaurantExplorerView } from './components/RestaurantExplorerView';
import { MenuView } from './components/MenuView';
import { OrdersView } from './components/OrdersView';
import { GroupOrderView } from './components/GroupOrderView';
import { ProfileView } from './components/ProfileView';
import { ToastContainer, type ToastItem, type ToastType } from './components/ToastContainer';

function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);

  const [cities, setCities] = useState<string[]>([]);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [datasetStats, setDatasetStats] = useState<{ restaurants: number; dishes: number } | null>(null);

  const [setupSubmitting, setSetupSubmitting] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);

  const [view, setView] = useState<AppView>('chat');
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [initialGroupCode, setInitialGroupCode] = useState<string | undefined>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('group')?.trim().toUpperCase() || undefined;
  });

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Chat state (persisted on backend; MCP tool traces stay internal)
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [chatSending, setChatSending] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [memory, setMemory] = useState<UserMemorySummary | null>(null);
  const [weather, setWeather] = useState<WeatherRecommendationResponse | null>(null);

  // Cart state
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [pendingMismatchDish, setPendingMismatchDish] = useState<{
    dish: Dish;
    message: string;
  } | null>(null);

  // Preview & checkout state
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Orders state
  const [orderIds, setOrderIds] = useState<string[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: ToastType, title: string, message?: string) => {
    const id = createLocalId('toast');
    setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshCart = useCallback(async (activeToken: string) => {
    setCartLoading(true);
    try {
      const data = await api.getCart(activeToken);
      setCart(data);
    } catch {
      // Handled gracefully elsewhere if session expired
    } finally {
      setCartLoading(false);
    }
  }, []);

  const refreshOrders = useCallback(async (activeToken: string, _ids?: string[]) => {
    setOrdersLoading(true);
    try {
      const res = await api.listOrders(activeToken);
      setOrders(res.orders);
      setOrderIds(res.orders.map((o) => o.order_id));
    } catch {
      // ignore gracefully
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  const hydrateUserContext = useCallback(
    async (activeToken: string) => {
      const [convRes, memRes, weatherRes] = await Promise.allSettled([
        api.listConversations(activeToken),
        api.getMemory(activeToken),
        api.getWeatherRecommendations(activeToken),
      ]);

      if (convRes.status === 'fulfilled') {
        const summaries = convRes.value.conversations;
        const mapped: ConversationRecord[] = summaries.map((s) => ({
          id: s.id,
          serverConversationId: s.id,
          title: s.title,
          messages: [],
          updatedAt: s.updatedAt,
        }));
        setConversations(mapped);
        if (mapped.length > 0) {
          try {
            const firstFull = await api.getConversation(activeToken, mapped[0].id);
            setConversations((prev) =>
              prev.map((c) =>
                c.id === firstFull.id ? { ...c, messages: firstFull.messages } : c
              )
            );
            setActiveConvId(firstFull.id);
          } catch {
            // ignore
          }
        }
      }

      if (memRes.status === 'fulfilled') {
        setMemory(memRes.value.memory);
      }
      if (weatherRes.status === 'fulfilled') {
        setWeather(weatherRes.value);
      }

      await Promise.all([refreshCart(activeToken), refreshOrders(activeToken)]);
    },
    [refreshCart, refreshOrders]
  );

  // Boot: load dataset metadata and restore session if backend still recognizes the token.
  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      try {
        const health = await api.getHealth();
        if (!cancelled) {
          setCities(health.dataset.cities);
          setCuisines(health.dataset.cuisines);
          setDatasetStats({
            restaurants: health.dataset.total_restaurants,
            dishes: health.dataset.total_dishes,
          });
        }
      } catch {
        // Backend may still be starting; setup screen displays errors on submit.
      }

      const stored = loadStoredSession();
      if (stored.token) {
        try {
          const liveUser = await api.getMe(stored.token);
          if (!cancelled) {
            saveStoredSession(stored.token, liveUser);
            setToken(stored.token);
            setUser(liveUser);
            if (initialGroupCode) {
              setView('groups');
            }
            await hydrateUserContext(stored.token);
          }
        } catch {
          clearStoredSession();
        }
      }

      if (!cancelled) setBooting(false);
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [refreshCart, refreshOrders]);

  // Persist conversations & order IDs within current browser session
  useEffect(() => {
    if (token) saveStoredConversations(conversations);
  }, [conversations, token]);

  useEffect(() => {
    if (token) saveStoredOrderIds(orderIds);
  }, [orderIds, token]);

  const completeSignIn = async (
    nextToken: string,
    nextUser: User,
    welcomeTitle: string,
    welcomeDesc: string
  ) => {
    saveStoredSession(nextToken, nextUser);
    setToken(nextToken);
    setUser(nextUser);
    setConversations([]);
    setActiveConvId(null);
    setOrderIds([]);
    setOrders([]);
    setView(initialGroupCode ? 'groups' : 'chat');
    await hydrateUserContext(nextToken);
    pushToast('success', welcomeTitle, welcomeDesc);
  };

  const handleLogin = async (email: string, password: string) => {
    setSetupSubmitting(true);
    setSetupError(null);
    try {
      const session = await api.login({ email, password });
      const needsSetup = !session.user.profileCompleted;
      await completeSignIn(
        session.token,
        session.user,
        needsSetup
          ? 'Finish setting up your profile'
          : `Welcome back${session.user.name ? `, ${session.user.name}` : ''}!`,
        needsSetup
          ? 'Choose your city, food preference, allergies, and budget to continue.'
          : 'Your cart, orders, and preferences are ready.'
      );
    } catch (err) {
      setSetupError(err instanceof ApiError ? err.message : 'Unable to log in.');
    } finally {
      setSetupSubmitting(false);
    }
  };

  const handleSignup = async (name: string, email: string, password: string) => {
    setSetupSubmitting(true);
    setSetupError(null);
    try {
      const session = await api.signup({ name, email, password });
      await completeSignIn(
        session.token,
        session.user,
        `Account created, ${name}!`,
        'Please complete your profile setup to continue to Home.'
      );
    } catch (err) {
      setSetupError(err instanceof ApiError ? err.message : 'Unable to sign up.');
    } finally {
      setSetupSubmitting(false);
    }
  };

  const handleSaveProfile = async (
    profile: UserProfile & { name?: string },
    goHomeAfter = false
  ) => {
    if (!token) return;
    setProfileSaving(true);
    setSetupError(null);
    try {
      const updated = await api.updateProfile(token, profile);
      setUser(updated);
      saveStoredSession(token, updated);
      await Promise.all([
        refreshCart(token),
        api.getWeatherRecommendations(token).then(setWeather).catch(() => {}),
      ]);
      if (goHomeAfter) {
        setView('chat');
      }
      pushToast(
        'success',
        'Preferences saved!',
        `${updated.city} · ${updated.diet} profile is now active.`
      );
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Could not save profile preferences.';
      setSetupError(message);
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Update failed',
        message
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleLogout = async () => {
    const activeToken = token;
    if (activeToken) {
      try {
        await api.logout(activeToken);
      } catch {
        // Proceed with local logout even if token already expired.
      }
    }
    clearStoredSession();
    setToken(null);
    setUser(null);
    setCart(null);
    setPreview(null);
    setConversations([]);
    setActiveConvId(null);
    setOrderIds([]);
    setOrders([]);
    setSelectedRestaurantId(null);
    setView('chat');
    setSetupError(null);
    pushToast('info', 'Logged out', 'Your session token has been revoked.');
  };

  const activeConversation = conversations.find((c) => c.id === activeConvId) ?? null;

  const handleNewChat = () => {
    setActiveConvId(null);
    setView('chat');
    setMobileNavOpen(false);
  };

  const handleSendChat = async (text: string) => {
    if (!token || chatSending) return;

    let convId = activeConvId;
    let serverConvId = activeConversation?.serverConversationId;
    const userMsg: ChatMessage = {
      id: createLocalId('msg'),
      role: 'user',
      text,
      timestamp: new Date().toISOString(),
    };

    if (!convId) {
      convId = createLocalId('conv');
      const newConv: ConversationRecord = {
        id: convId,
        title: text.slice(0, 42),
        messages: [userMsg],
        updatedAt: new Date().toISOString(),
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConvId(convId);
    } else {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, userMsg], updatedAt: new Date().toISOString() }
            : c
        )
      );
    }

    setChatSending(true);
    setLiveStatus('Finding the best options for you...');

    const friendlyToolStatus: Record<string, string> = {
      search_restaurants: 'Finding great places nearby...',
      get_menu: 'Browsing the menu...',
      add_to_cart: 'Updating your cart...',
      view_cart: 'Checking your cart...',
      preview_order: 'Calculating your bill...',
      place_order: 'Placing your order...',
      track_order: 'Checking order status...',
      cancel_order: 'Cancelling your order...',
    };

    try {
      let streamError: ApiError | null = null;
      let finalPayload: {
        conversationId: string;
        reply: string;
        toolCalls: GenieToolCallTrace[];
      } | null = null;

      await api.genieChatStream(token, text, serverConvId, (event) => {
        if (event.type === 'status') {
          setLiveStatus('Finding the best options for you...');
        } else if (event.type === 'meta') {
          setConversations((prev) =>
            prev.map((c) =>
              c.id === convId ? { ...c, serverConversationId: event.conversationId } : c
            )
          );
        } else if (event.type === 'tool_start') {
          setLiveStatus(
            friendlyToolStatus[event.toolCall.name] ?? 'Working on your request...'
          );
        } else if (event.type === 'done') {
          finalPayload = event.payload;
        } else if (event.type === 'error') {
          streamError = new ApiError(
            event.statusCode ?? 500,
            event.error,
            event.message
          );
        }
      });

      if (streamError) {
        throw streamError;
      }

      if (!finalPayload) {
        throw new ApiError(500, 'Stream interrupted', 'Genie response ended unexpectedly.');
      }

      const res = finalPayload as {
        conversationId: string;
        reply: string;
        toolCalls: GenieToolCallTrace[];
      };

      const botMsg: ChatMessage = {
        id: createLocalId('msg'),
        role: 'assistant',
        text: res.reply,
        timestamp: new Date().toISOString(),
        toolCalls: res.toolCalls,
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                id: res.conversationId,
                serverConversationId: res.conversationId,
                messages: [...c.messages, botMsg],
                updatedAt: new Date().toISOString(),
              }
            : c
        )
      );
      setActiveConvId(res.conversationId);

      // Sync right-side cart, orders, and memory if MCP tools changed state
      const toolNames = res.toolCalls.filter((t) => t.ok).map((t) => t.name);
      if (toolNames.includes('add_to_cart') || toolNames.includes('place_order')) {
        await refreshCart(token);
      }
      if (toolNames.includes('place_order') || toolNames.includes('cancel_order')) {
        await refreshOrders(token);
        api
          .getMemory(token)
          .then((m) => setMemory(m.memory))
          .catch(() => {});
      }
    } catch (err) {
      const errorCode = err instanceof ApiError ? err.code : 'Error';
      const errorMessage =
        err instanceof ApiError ? err.message : 'Something went wrong while contacting Genie.';
      const errMsg: ChatMessage = {
        id: createLocalId('msg'),
        role: 'error',
        errorCode,
        text: errorMessage,
        timestamp: new Date().toISOString(),
      };
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, errMsg], updatedAt: new Date().toISOString() }
            : c
        )
      );
    } finally {
      setChatSending(false);
      setLiveStatus(null);
    }
  };

  const handleAddToCart = async (dish: Dish) => {
    if (!token) return;
    setBusyDishId(dish.id);
    try {
      const updated = await api.addToCart(token, dish.id, 1);
      setCart(updated);
      pushToast('success', `Added ${dish.name}`, `Cart subtotal: ₹${updated.subtotal}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'Restaurant mismatch') {
        setPendingMismatchDish({ dish, message: err.message });
      } else {
        pushToast(
          err instanceof ApiError && err.status === 422 ? 'warning' : 'error',
          err instanceof ApiError ? err.code : 'Could not add dish',
          err instanceof ApiError ? err.message : 'Please try again.'
        );
      }
    } finally {
      setBusyDishId(null);
    }
  };

  const handleConfirmClearAndAdd = async () => {
    if (!token || !pendingMismatchDish) return;
    const dish = pendingMismatchDish.dish;
    setPendingMismatchDish(null);
    setBusyDishId(dish.id);
    try {
      await api.clearCart(token);
      const updated = await api.addToCart(token, dish.id, 1);
      setCart(updated);
      pushToast('success', `Started new cart with ${dish.name}`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Could not replace cart',
        err instanceof ApiError ? err.message : 'Please try again.'
      );
    } finally {
      setBusyDishId(null);
    }
  };

  const handleUpdateCartQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setBusyDishId(dishId);
    try {
      const updated = await api.updateCartItem(token, dishId, quantity);
      setCart(updated);
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Update failed',
        err instanceof ApiError ? err.message : 'Could not update quantity.'
      );
    } finally {
      setBusyDishId(null);
    }
  };

  const handleRemoveCartItem = async (dishId: string) => {
    if (!token) return;
    setBusyDishId(dishId);
    try {
      const updated = await api.removeCartItem(token, dishId);
      setCart(updated);
      pushToast('info', 'Item removed from cart');
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Remove failed',
        err instanceof ApiError ? err.message : 'Could not remove item.'
      );
    } finally {
      setBusyDishId(null);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    try {
      const updated = await api.clearCart(token);
      setCart(updated);
      pushToast('info', 'Cart cleared');
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Clear failed',
        err instanceof ApiError ? err.message : 'Could not clear cart.'
      );
    }
  };

  const handlePreviewOrder = async () => {
    if (!token) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const data = await api.previewOrder(token);
      setPreview(data);
      setMobileCartOpen(false);
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Preview failed',
        err instanceof ApiError ? err.message : 'Could not preview order.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePlaceOrder = async (
    confirmationId: string,
    highValueConfirmationId?: string
  ) => {
    if (!token) return;
    setPlacingOrder(true);
    setPreviewError(null);
    try {
      const order = await api.placeOrder(token, confirmationId, highValueConfirmationId);
      setPreview(null);
      const nextIds = [order.order_id, ...orderIds.filter((id) => id !== order.order_id)];
      setOrderIds(nextIds);
      setOrders((prev) => [order, ...prev.filter((o) => o.order_id !== order.order_id)]);
      await refreshCart(token);
      setView('orders');
      pushToast('success', 'Order placed!', `Order ${order.order_id} sent to ${order.restaurant.name}.`);
    } catch (err) {
      const msg = err instanceof ApiError ? `${err.code}: ${err.message}` : 'Order placement failed.';
      setPreviewError(msg);
      pushToast('error', err instanceof ApiError ? err.code : 'Order failed', err instanceof ApiError ? err.message : undefined);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleRefreshOrder = async (
    orderId: string,
    silent = false
  ): Promise<Order | null> => {
    if (!token) return null;
    if (!silent) setBusyOrderId(orderId);
    try {
      const updated = await api.trackOrder(token, orderId);
      setOrders((prev) => {
        const exists = prev.some((o) => o.order_id === orderId);
        return exists
          ? prev.map((o) => (o.order_id === orderId ? updated : o))
          : [updated, ...prev];
      });
      if (!orderIds.includes(orderId)) {
        setOrderIds((prev) => [orderId, ...prev]);
      }
      if (!silent) {
        const label = updated.status
          .toLowerCase()
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase());
        pushToast('info', 'Status refreshed', `Order is currently ${label}.`);
      }
      return updated;
    } catch (err) {
      if (!silent) {
        pushToast(
          'error',
          err instanceof ApiError ? err.code : 'Tracking failed',
          err instanceof ApiError ? err.message : 'Could not fetch order status.'
        );
      }
      return null;
    } finally {
      if (!silent) setBusyOrderId(null);
    }
  };

  const handleCancelOrder = async (orderId: string): Promise<boolean> => {
    if (!token) return false;
    setBusyOrderId(orderId);
    try {
      const updated = await api.cancelOrder(token, orderId);
      setOrders((prev) => prev.map((o) => (o.order_id === orderId ? updated : o)));
      pushToast('info', 'Order cancelled', `Your order has been cancelled.`);
      return true;
    } catch (err) {
      pushToast(
        'error',
        err instanceof ApiError ? err.code : 'Cancel failed',
        err instanceof ApiError ? err.message : 'Could not cancel order.'
      );
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleReorderOrder = async (
    orderId: string,
    replaceCart = false
  ): Promise<'ok' | 'mismatch' | 'error'> => {
    if (!token) return 'error';
    setBusyOrderId(orderId);
    try {
      const result = await api.reorderOrder(token, orderId, replaceCart);
      setCart(result.cart);

      const addedCount = result.added_items.reduce((sum, i) => sum + i.quantity, 0);
      const notes: string[] = [];
      if (result.price_changes) {
        notes.push('Current menu prices were applied.');
      }
      if (result.skipped_items.length > 0) {
        const names = result.skipped_items.map((s) => s.name).join(', ');
        notes.push(`Skipped ${result.skipped_items.length} item(s): ${names}.`);
      }

      pushToast(
        result.skipped_items.length > 0 || result.price_changes ? 'warning' : 'success',
        `Added ${addedCount} item${addedCount === 1 ? '' : 's'} to cart`,
        notes.length > 0
          ? `${notes.join(' ')} Review your cart before placing the order.`
          : `Ready in your cart from ${result.restaurant.name}. Review before ordering.`
      );
      // Show cart drawer on smaller screens so user immediately sees reordered items.
      if (window.innerWidth < 1280) {
        setMobileCartOpen(true);
      }
      return 'ok';
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code.toLowerCase().includes('mismatch')
      ) {
        return 'mismatch';
      }
      pushToast(
        err instanceof ApiError && err.status === 422 ? 'warning' : 'error',
        err instanceof ApiError ? err.code : 'Reorder failed',
        err instanceof ApiError ? err.message : 'Could not reorder items.'
      );
      return 'error';
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCopyOrderId = (orderId: string) => {
    navigator.clipboard?.writeText(orderId).then(
      () => pushToast('success', 'Order ID copied', orderId),
      () => pushToast('info', 'Order ID', orderId)
    );
  };

  const navigate = (nextView: AppView) => {
    setView(nextView);
    setMobileNavOpen(false);
    if (nextView === 'orders' && token && orderIds.length > 0) {
      refreshOrders(token, orderIds);
    }
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2]">
        <div className="flex flex-col items-center gap-3">
          <Logo size="lg" />
          <p className="text-sm text-[#8C847A]">Connecting to Twiggy Genie...</p>
        </div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <>
        <AuthScreen
          submitting={setupSubmitting}
          error={setupError}
          datasetStats={datasetStats}
          onLogin={handleLogin}
          onSignup={handleSignup}
          onClearError={() => setSetupError(null)}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Enforce mandatory Profile Setup before entering Home for new/incomplete profiles.
  if (!user.profileCompleted) {
    return (
      <>
        <ProfileSetupScreen
          user={user}
          submitting={profileSaving}
          error={setupError}
          onSubmit={(profile) => handleSaveProfile(profile, true)}
          onLogout={handleLogout}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const navItems: Array<{ id: AppView; label: string; icon: typeof Compass; badge?: number }> = [
    { id: 'chat', label: 'Genie Chat', icon: MessageSquareText },
    { id: 'explore', label: 'Explore Restaurants', icon: Compass },
    { id: 'groups', label: 'Group Orders', icon: Users },
    { id: 'orders', label: 'My Orders', icon: Package, badge: orders.length || undefined },
    { id: 'profile', label: 'My Profile', icon: UserIcon },
  ];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#F7F2EA] border-r border-[#E8E0D5]">
      <div className="flex items-center justify-between px-4 py-4">
        <Logo size="sm" subtitle={`${user.city} · ${user.diet}`} />
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-lg p-1.5 text-[#8C847A] hover:bg-[#EDE6DA] lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition hover:bg-[#C2410C]"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Chat
        </button>
      </div>

      <nav className="mt-4 space-y-1 px-3" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id || (item.id === 'explore' && view === 'menu');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? 'bg-white text-[#EA580C] shadow-xs'
                  : 'text-[#5C564E] hover:bg-[#EFE8DD] hover:text-[#1F1D1A]'
              }`}
              aria-current={active ? 'page' : undefined}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
              </span>
              {item.badge ? (
                <span className="rounded-full bg-[#FFF1E6] px-2 py-0.5 text-[10px] font-bold text-[#C2410C]">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Conversation history */}
      <div className="mt-5 flex-1 overflow-y-auto px-3">
        <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wide text-[#8C847A]">
          Conversations
        </p>
        {conversations.length === 0 ? (
          <p className="px-2 text-xs text-[#9A9186]">No conversations yet.</p>
        ) : (
          <div className="space-y-1">
            {conversations.map((conv) => {
              const active = view === 'chat' && conv.id === activeConvId;
              return (
                <div key={conv.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setActiveConvId(conv.id);
                      setView('chat');
                      setMobileNavOpen(false);
                      if (conv.serverConversationId && conv.messages.length === 0 && token) {
                        try {
                          const full = await api.getConversation(
                            token,
                            conv.serverConversationId
                          );
                          setConversations((prev) =>
                            prev.map((c) =>
                              c.id === conv.id ? { ...c, messages: full.messages } : c
                            )
                          );
                        } catch {
                          // ignore
                        }
                      }
                    }}
                    className={`min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                      active
                        ? 'bg-white text-[#1F1D1A] shadow-xs'
                        : 'text-[#5C564E] hover:bg-[#EFE8DD]'
                    }`}
                  >
                    {conv.title}
                  </button>
                  {conv.serverConversationId && token ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.deleteConversation(token, conv.serverConversationId!);
                          setConversations((prev) => prev.filter((c) => c.id !== conv.id));
                          if (activeConvId === conv.id) setActiveConvId(null);
                        } catch {
                          // ignore
                        }
                      }}
                      className="rounded-lg p-1 text-[#9A9186] opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                      aria-label="Delete conversation"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer user pill + Logout */}
      <div className="space-y-2 border-t border-[#E8E0D5] p-3">
        <button
          type="button"
          onClick={() => navigate('profile')}
          className="flex w-full items-center gap-2.5 rounded-2xl bg-white p-2.5 text-left transition hover:bg-[#FAF7F2]"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFF1E6] text-[#EA580C]">
            <UserIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-[#1F1D1A]">
              {user.name ?? `${user.diet} · ${user.city}`}
            </p>
            <p className="truncate text-[10px] text-[#8C847A]">
              {user.email ?? `Budget ₹${user.budget}`}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E8E0D5] bg-transparent px-3 py-1.5 text-xs font-semibold text-[#5C564E] transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Log Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#FAF7F2]">
      {/* Desktop Left Sidebar */}
      <div className="hidden w-64 shrink-0 lg:block">{sidebarContent}</div>

      {/* Mobile Left Drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-stone-950/35"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 h-full w-72">{sidebarContent}</div>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header */}
        <header className="flex items-center justify-between border-b border-[#E8E0D5] bg-white px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="rounded-xl p-1.5 text-[#1F1D1A] hover:bg-[#FAF7F2]"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Logo size="sm" />
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="relative rounded-xl p-1.5 text-[#1F1D1A] hover:bg-[#FAF7F2]"
            aria-label="Open cart"
          >
            <ShoppingBag className="h-5 w-5" />
            {cart && cart.item_count > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#EA580C] px-1 text-[10px] font-bold text-white">
                {cart.item_count}
              </span>
            ) : null}
          </button>
        </header>

        {/* Tablet/Desktop Top Bar for Cart Drawer toggle on lg (below xl) */}
        <div className="hidden items-center justify-end border-b border-[#E8E0D5] bg-white/80 px-5 py-2.5 lg:flex xl:hidden">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#FFF1E6] px-3 py-1.5 text-xs font-semibold text-[#C2410C] hover:bg-[#FFE3CC]"
          >
            <ShoppingBag className="h-4 w-4" />
            Cart ({cart?.item_count ?? 0})
          </button>
        </div>

        {/* Active View */}
        <main className="min-h-0 flex-1 overflow-hidden">
          {view === 'chat' ? (
            <ChatView
              user={user}
              conversationId={activeConvId}
              messages={activeConversation?.messages ?? []}
              sending={chatSending}
              liveStatus={liveStatus}
              memory={memory}
              weather={weather}
              busyDishId={busyDishId}
              onSend={handleSendChat}
              onQuickExplore={() => navigate('explore')}
              onAddToCart={handleAddToCart}
              onViewMenu={(id) => {
                setSelectedRestaurantId(id);
                setView('menu');
              }}
              onOpenOrders={() => navigate('orders')}
            />
          ) : view === 'explore' ? (
            <RestaurantExplorerView
              token={token}
              user={user}
              cities={cities}
              cuisines={cuisines}
              onSelectRestaurant={(id) => {
                setSelectedRestaurantId(id);
                setView('menu');
              }}
            />
          ) : view === 'menu' && selectedRestaurantId ? (
            <MenuView
              token={token}
              restaurantId={selectedRestaurantId}
              user={user}
              busyDishId={busyDishId}
              onBack={() => navigate('explore')}
              onAddToCart={handleAddToCart}
            />
          ) : view === 'groups' ? (
            <GroupOrderView
              token={token}
              user={user}
              initialInviteCode={initialGroupCode}
              onToast={pushToast}
              onOrderPlaced={(order) => {
                setInitialGroupCode(undefined);
                setOrders((prev) => [order, ...prev.filter((o) => o.order_id !== order.order_id)]);
                setView('orders');
              }}
            />
          ) : view === 'orders' ? (
            <OrdersView
              orders={orders}
              loading={ordersLoading}
              busyOrderId={busyOrderId}
              onRefreshAll={() => refreshOrders(token)}
              onRefreshOrder={handleRefreshOrder}
              onCancelOrder={handleCancelOrder}
              onReorder={handleReorderOrder}
              onTrackById={(id) => handleRefreshOrder(id, false)}
              onExplore={() => navigate('explore')}
              onCopyOrderId={handleCopyOrderId}
            />
          ) : (
            <ProfileView
              user={user}
              cities={cities}
              saving={profileSaving}
              onSaveProfile={handleSaveProfile}
              onLogout={handleLogout}
            />
          )}
        </main>
      </div>

      {/* Desktop Right Cart Sidebar */}
      <div className="hidden w-80 shrink-0 border-l border-[#E8E0D5] xl:block">
        <CartSidebar
          cart={cart}
          loading={cartLoading}
          busyDishId={busyDishId}
          previewLoading={previewLoading}
          onUpdateQty={handleUpdateCartQty}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={handleClearCart}
          onPreviewOrder={handlePreviewOrder}
          onExplore={() => navigate('explore')}
        />
      </div>

      {/* Mobile/Tablet Cart Drawer */}
      {mobileCartOpen ? (
        <div className="fixed inset-0 z-40 flex justify-end xl:hidden">
          <div
            className="fixed inset-0 bg-stone-950/35"
            onClick={() => setMobileCartOpen(false)}
          />
          <div className="relative z-10 h-full w-80 max-w-[90vw] shadow-2xl">
            <CartSidebar
              cart={cart}
              loading={cartLoading}
              busyDishId={busyDishId}
              previewLoading={previewLoading}
              onUpdateQty={handleUpdateCartQty}
              onRemoveItem={handleRemoveCartItem}
              onClearCart={handleClearCart}
              onPreviewOrder={handlePreviewOrder}
              onExplore={() => navigate('explore')}
              onCloseDrawer={() => setMobileCartOpen(false)}
            />
          </div>
        </div>
      ) : null}

      {/* Order Preview & Explicit Confirmation Modal */}
      <OrderPreviewModal
        preview={preview}
        placing={placingOrder}
        error={previewError}
        onClose={() => {
          setPreview(null);
          setPreviewError(null);
        }}
        onConfirmPlace={handlePlaceOrder}
      />

      {/* Restaurant Mismatch Clear-Cart Confirmation Modal */}
      {pendingMismatchDish ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-[#1F1D1A]">Replace your cart?</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5C564E]">
              {pendingMismatchDish.message}
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setPendingMismatchDish(null)}
                className="flex-1 rounded-xl border border-[#E8E0D5] px-4 py-2.5 text-sm font-semibold text-[#5C564E] hover:bg-[#FAF7F2]"
              >
                Keep current cart
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAndAdd}
                className="flex-1 rounded-xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C]"
              >
                Clear & add dish
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
