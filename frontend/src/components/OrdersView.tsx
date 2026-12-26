import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { formatDateTime, formatInr } from '../lib/format';
import type { Order } from '../types/api';
import { CancelOrderModal } from './CancelOrderModal';
import { OrderDetailsModal } from './OrderDetailsModal';
import { ORDER_STATUS_LABELS, OrderTimeline } from './OrderTimeline';

type OrderTab = 'active' | 'delivered' | 'cancelled';

interface OrdersViewProps {
  orders: Order[];
  loading: boolean;
  busyOrderId: string | null;
  onRefreshAll: () => void;
  onRefreshOrder: (orderId: string, silent?: boolean) => Promise<Order | null> | void;
  onCancelOrder: (orderId: string) => Promise<boolean>;
  onReorder: (orderId: string, replaceCart?: boolean) => Promise<'ok' | 'mismatch' | 'error'>;
  onTrackById: (orderId: string) => Promise<Order | null>;
  onExplore: () => void;
  onCopyOrderId: (orderId: string) => void;
}

export function OrdersView({
  orders,
  loading,
  busyOrderId,
  onRefreshAll,
  onRefreshOrder,
  onCancelOrder,
  onReorder,
  onTrackById,
  onExplore,
  onCopyOrderId,
}: OrdersViewProps) {
  const [activeTab, setActiveTab] = useState<OrderTab>('active');
  const [trackInput, setTrackInput] = useState('');
  const [trackBusy, setTrackBusy] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<'details' | 'track'>('details');
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [mismatchOrder, setMismatchOrder] = useState<Order | null>(null);

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'),
    [orders]
  );
  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.status === 'DELIVERED'),
    [orders]
  );
  const cancelledOrders = useMemo(
    () => orders.filter((o) => o.status === 'CANCELLED'),
    [orders]
  );

  // If the user has no active orders on initial load, switch gracefully to a non-empty tab.
  const [initializedTab, setInitializedTab] = useState(false);
  useEffect(() => {
    if (initializedTab || loading) return;
    if (orders.length > 0) {
      if (activeOrders.length === 0) {
        if (deliveredOrders.length > 0) setActiveTab('delivered');
        else if (cancelledOrders.length > 0) setActiveTab('cancelled');
      }
      setInitializedTab(true);
    }
  }, [
    initializedTab,
    loading,
    orders.length,
    activeOrders.length,
    deliveredOrders.length,
    cancelledOrders.length,
  ]);

  const hasActiveOrders = activeOrders.length > 0;

  // Periodic background refresh every 5s while any order is active.
  useEffect(() => {
    if (!autoRefresh || !hasActiveOrders) return;
    const timer = window.setInterval(() => {
      onRefreshAll();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, hasActiveOrders, onRefreshAll]);

  const selectedOrder = selectedOrderId
    ? orders.find((o) => o.order_id === selectedOrderId) ?? null
    : null;

  const displayedOrders =
    activeTab === 'active'
      ? activeOrders
      : activeTab === 'delivered'
        ? deliveredOrders
        : cancelledOrders;

  const handleTrackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = trackInput.trim();
    if (!id) return;
    setTrackBusy(true);
    try {
      const found = await onTrackById(id);
      if (found) {
        setSelectedOrderId(found.order_id);
        setModalMode('track');
        if (found.status === 'DELIVERED') setActiveTab('delivered');
        else if (found.status === 'CANCELLED') setActiveTab('cancelled');
        else setActiveTab('active');
        setTrackInput('');
      }
    } finally {
      setTrackBusy(false);
    }
  };

  const handleConfirmCancel = async (orderId: string) => {
    const ok = await onCancelOrder(orderId);
    if (ok) {
      setCancelTarget(null);
      setActiveTab('cancelled');
    }
  };

  const handleReorderClick = async (order: Order) => {
    const outcome = await onReorder(order.order_id, false);
    if (outcome === 'mismatch') {
      setMismatchOrder(order);
    } else if (outcome === 'ok') {
      setSelectedOrderId(null);
    }
  };

  const handleConfirmReplaceReorder = async () => {
    if (!mismatchOrder) return;
    const outcome = await onReorder(mismatchOrder.order_id, true);
    if (outcome === 'ok' || outcome === 'error') {
      setMismatchOrder(null);
      if (outcome === 'ok') setSelectedOrderId(null);
    }
  };

  const tabs: Array<{
    key: OrderTab;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      key: 'active',
      label: 'Active',
      count: activeOrders.length,
      icon: <Truck className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      key: 'delivered',
      label: 'Delivered',
      count: deliveredOrders.length,
      icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      key: 'cancelled',
      label: 'Cancelled',
      count: cancelledOrders.length,
      icon: <XCircle className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-4xl">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1
              className="text-2xl font-bold tracking-tight text-[#1F1D1A] sm:text-3xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              My Orders
            </h1>
            <p className="mt-1 text-sm text-[#5C564E]">
              Track live deliveries, review past bills, or reorder your favourites safely.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#5C564E]">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="h-4 w-4 rounded accent-[#EA580C]"
              />
              Auto-refresh
            </label>
            <button
              type="button"
              onClick={onRefreshAll}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E0D5] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F1D1A] transition hover:bg-[#FAF7F2] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Track by Order ID */}
        <form
          onSubmit={handleTrackSubmit}
          className="mt-5 flex flex-col gap-2 rounded-2xl border border-[#E8E0D5] bg-white p-3 shadow-xs sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9A9186]" />
            <input
              type="text"
              value={trackInput}
              onChange={(e) => setTrackInput(e.target.value)}
              placeholder="Track by Order ID (e.g., ORD-...)"
              className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] py-2 pr-3 pl-9 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:outline-none"
              aria-label="Track order by ID"
            />
          </div>
          <button
            type="submit"
            disabled={!trackInput.trim() || trackBusy}
            className="rounded-xl bg-[#1F1D1A] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#3A3631] disabled:opacity-45"
          >
            {trackBusy ? 'Finding...' : 'Track Order'}
          </button>
        </form>

        {/* Active / Delivered / Cancelled Tabs */}
        <div
          className="mt-5 inline-flex w-full flex-wrap gap-1.5 rounded-2xl border border-[#E8E0D5] bg-white p-1.5 sm:w-auto"
          role="tablist"
          aria-label="Order history categories"
        >
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition sm:flex-none ${
                  isSelected
                    ? 'bg-[#EA580C] text-white shadow-xs'
                    : 'text-[#5C564E] hover:bg-[#FAF7F2] hover:text-[#1F1D1A]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    isSelected
                      ? 'bg-white/25 text-white'
                      : 'bg-[#F4EFE6] text-[#5C564E]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Orders List / States */}
        {loading && orders.length === 0 ? (
          <div className="mt-5 space-y-4">
            {[1, 2].map((n) => (
              <div
                key={n}
                className="h-44 animate-pulse rounded-3xl border border-[#E8E0D5] bg-white"
              />
            ))}
          </div>
        ) : displayedOrders.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-[#D8CEC0] bg-white/75 px-6 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF7F2] text-[#C5B9AA]">
              {activeTab === 'active' ? (
                <Truck className="h-6 w-6" aria-hidden="true" />
              ) : activeTab === 'delivered' ? (
                <Package className="h-6 w-6" aria-hidden="true" />
              ) : (
                <XCircle className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <p className="mt-3 text-base font-semibold text-[#1F1D1A]">
              {activeTab === 'active'
                ? 'No active orders right now'
                : activeTab === 'delivered'
                  ? 'No delivered orders yet'
                  : 'No cancelled orders'}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-[#5C564E]">
              {activeTab === 'active'
                ? 'Once you place an order, you can track every step live right here.'
                : activeTab === 'delivered'
                  ? 'Completed orders will appear here so you can inspect receipts and reorder in one click.'
                  : 'Orders you cancel before they leave the kitchen will be listed here.'}
            </p>
            {activeTab !== 'cancelled' ? (
              <button
                type="button"
                onClick={onExplore}
                className="mt-5 rounded-2xl bg-[#EA580C] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#C2410C]"
              >
                Explore Restaurants
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {displayedOrders.map((order) => {
              const isCancelled = order.status === 'CANCELLED';
              const isDelivered = order.status === 'DELIVERED';
              const isActive = !isCancelled && !isDelivered;
              const isEligibleReorder = isDelivered || isCancelled;
              const busy = busyOrderId === order.order_id;
              const totalQty = order.items.reduce((sum, i) => sum + i.quantity, 0);
              const itemsPreview = order.items
                .slice(0, 2)
                .map((i) => `${i.quantity}× ${i.name}`)
                .join(', ');
              const remainingItems = order.items.length - 2;

              return (
                <article
                  key={order.order_id}
                  className="rounded-3xl border border-[#E8E0D5] bg-white p-5 shadow-xs transition hover:border-[#D8CEC0] sm:p-6"
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-base font-bold text-[#1F1D1A]">
                          {order.restaurant.name}
                        </h2>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isCancelled
                              ? 'bg-red-100 text-red-700'
                              : isDelivered
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-[#FFF1E6] text-[#C2410C]'
                          }`}
                        >
                          {ORDER_STATUS_LABELS[order.status]}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#5C564E]">
                        {order.restaurant.cuisine} · {order.restaurant.city}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#8C847A]">
                        <span>
                          Order ID:{' '}
                          <span className="font-mono text-[#5C564E]">{order.order_id}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopyOrderId(order.order_id)}
                          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold text-[#5C564E] transition hover:bg-[#F4EFE6] hover:text-[#EA580C]"
                          aria-label={`Copy Order ID ${order.order_id}`}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <span>·</span>
                        <span>{formatDateTime(order.created_at)}</span>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-lg font-bold text-[#1F1D1A]">
                        {formatInr(order.total)}
                      </p>
                      {isActive ? (
                        <p className="inline-flex items-center gap-1 text-xs font-medium text-[#5C564E]">
                          <Clock className="h-3.5 w-3.5 text-[#EA580C]" />
                          ETA {order.eta.total_minutes} min
                        </p>
                      ) : (
                        <p className="text-[11px] text-[#8C847A]">
                          {totalQty} item{totalQty === 1 ? '' : 's'}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Items Summary */}
                  <p className="mt-3.5 rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2]/70 px-3.5 py-2.5 text-xs leading-relaxed text-[#1F1D1A]">
                    {itemsPreview}
                    {remainingItems > 0 ? (
                      <span className="font-medium text-[#8C847A]">
                        {' '}
                        + {remainingItems} more dish{remainingItems === 1 ? '' : 'es'}
                      </span>
                    ) : null}
                  </p>

                  {/* Compact Live Timeline on Active Orders */}
                  {isActive ? (
                    <div className="mt-4">
                      <OrderTimeline order={order} compact />
                    </div>
                  ) : null}

                  {/* Action Buttons */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F0E9DE] pt-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(order.order_id);
                          setModalMode('details');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E0D5] bg-white px-3.5 py-2 text-xs font-semibold text-[#1F1D1A] transition hover:bg-[#FAF7F2]"
                      >
                        <Eye className="h-3.5 w-3.5 text-[#5C564E]" />
                        View Details
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(order.order_id);
                          setModalMode('track');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          isActive
                            ? 'bg-[#FFF1E6] text-[#C2410C] hover:bg-[#FFE4CC]'
                            : 'border border-[#E8E0D5] bg-white text-[#1F1D1A] hover:bg-[#FAF7F2]'
                        }`}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        Track Order
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {order.can_cancel ? (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(order)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel Order
                        </button>
                      ) : null}

                      {isEligibleReorder ? (
                        <button
                          type="button"
                          onClick={() => handleReorderClick(order)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#C2410C] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {busy ? 'Adding...' : 'Reorder'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Order Details & Tracking Modal */}
      <OrderDetailsModal
        order={selectedOrder}
        initialMode={modalMode}
        busy={Boolean(selectedOrder && busyOrderId === selectedOrder.order_id)}
        onClose={() => setSelectedOrderId(null)}
        onRefresh={(id) => onRefreshOrder(id, true)}
        onRequestCancel={(order) => setCancelTarget(order)}
        onReorder={handleReorderClick}
        onCopyOrderId={onCopyOrderId}
      />

      {/* Cancel Confirmation Modal */}
      <CancelOrderModal
        order={cancelTarget}
        busy={Boolean(cancelTarget && busyOrderId === cancelTarget.order_id)}
        onKeep={() => setCancelTarget(null)}
        onConfirmCancel={handleConfirmCancel}
      />

      {/* Replace Cart Confirmation Modal for Cross-Restaurant Reorder */}
      {mismatchOrder ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="replace-cart-title"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <button
                type="button"
                onClick={() => setMismatchOrder(null)}
                className="rounded-xl p-1.5 text-[#8C847A] hover:bg-[#F4EFE6] hover:text-[#1F1D1A]"
                aria-label="Close replace cart dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <h2
              id="replace-cart-title"
              className="mt-4 text-xl font-bold text-[#1F1D1A]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Replace items in your cart?
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#5C564E]">
              Your cart currently has items from another restaurant. Clear your cart and add
              eligible items from{' '}
              <strong className="text-[#1F1D1A]">{mismatchOrder.restaurant.name}</strong>?
              You will review your cart before placing any order.
            </p>

            <div className="mt-6 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMismatchOrder(null)}
                className="flex-1 rounded-2xl border border-[#E8E0D5] bg-white px-4 py-2.5 text-sm font-semibold text-[#1F1D1A] transition hover:bg-[#FAF7F2]"
              >
                Keep Current Cart
              </button>
              <button
                type="button"
                onClick={handleConfirmReplaceReorder}
                disabled={busyOrderId === mismatchOrder.order_id}
                className="flex-1 rounded-2xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-60"
              >
                Clear Cart & Reorder
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
