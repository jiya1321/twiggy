import { useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  MapPin,
  RefreshCw,
  RotateCcw,
  Star,
  Store,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime, formatInr } from '../lib/format';
import type { Order, Restaurant } from '../types/api';
import { ORDER_STATUS_LABELS, OrderTimeline } from './OrderTimeline';
import { JainBadge, VegBadge } from './VegBadge';

interface OrderDetailsModalProps {
  order: Order | null;
  initialMode: 'details' | 'track';
  busy: boolean;
  onClose: () => void;
  onRefresh: (orderId: string) => void;
  onRequestCancel: (order: Order) => void;
  onReorder: (order: Order) => void;
  onCopyOrderId: (orderId: string) => void;
}

export function OrderDetailsModal({
  order,
  initialMode,
  busy,
  onClose,
  onRefresh,
  onRequestCancel,
  onReorder,
  onCopyOrderId,
}: OrderDetailsModalProps) {
  const [tab, setTab] = useState<'details' | 'track'>(initialMode);
  const [restaurantInfo, setRestaurantInfo] = useState<Restaurant | null>(null);

  useEffect(() => {
    setTab(initialMode);
  }, [initialMode, order?.order_id]);

  // Refresh the opened order immediately when opening Tracking, and every 5s while active.
  useEffect(() => {
    if (!order) return;
    const isActive = order.status !== 'DELIVERED' && order.status !== 'CANCELLED';
    if (tab === 'track' && isActive) {
      onRefresh(order.order_id);
      const timer = window.setInterval(() => {
        onRefresh(order.order_id);
      }, 5000);
      return () => window.clearInterval(timer);
    }
    return undefined;
    // Only re-subscribe when order ID, status, or tab changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.order_id, order?.status, tab]);

  // Fetch live restaurant metadata (hours, rating, open status) cleanly for the Details view.
  useEffect(() => {
    if (!order) {
      setRestaurantInfo(null);
      return;
    }
    let cancelled = false;
    api
      .getRestaurant(order.restaurant.id)
      .then((data) => {
        if (!cancelled) setRestaurantInfo(data);
      })
      .catch(() => {
        if (!cancelled) setRestaurantInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [order?.restaurant.id]);

  if (!order) return null;

  const isCancelled = order.status === 'CANCELLED';
  const isDelivered = order.status === 'DELIVERED';
  const isEligibleReorder = isDelivered || isCancelled;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-details-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-[#E8E0D5] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#EFE8DC] px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="order-details-title"
                className="truncate text-xl font-bold text-[#1F1D1A]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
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
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8C847A]">
              <span>
                Order ID: <span className="font-mono text-[#5C564E]">{order.order_id}</span>
              </span>
              <button
                type="button"
                onClick={() => onCopyOrderId(order.order_id)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#5C564E] transition hover:bg-[#F4EFE6] hover:text-[#EA580C]"
                aria-label="Copy Order ID"
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C847A] hover:bg-[#F4EFE6] hover:text-[#1F1D1A]"
            aria-label="Close order details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center justify-between gap-2 border-b border-[#EFE8DC] bg-[#FAF7F2] px-6 py-2.5">
          <div className="inline-flex rounded-xl border border-[#E8E0D5] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setTab('details')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'details'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[#5C564E] hover:text-[#1F1D1A]'
              }`}
            >
              Order Details
            </button>
            <button
              type="button"
              onClick={() => setTab('track')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'track'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-[#5C564E] hover:text-[#1F1D1A]'
              }`}
            >
              Track Order
            </button>
          </div>

          <button
            type="button"
            onClick={() => onRefresh(order.order_id)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E0D5] bg-white px-3 py-1.5 text-xs font-semibold text-[#1F1D1A] transition hover:bg-[#F4EFE6] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {tab === 'track' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2] px-4 py-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#1F1D1A]">
                  <Clock className="h-4 w-4 text-[#EA580C]" />
                  {isDelivered
                    ? 'Delivered'
                    : isCancelled
                      ? 'Order cancelled'
                      : `Estimated delivery: ${order.eta.total_minutes} min`}
                </span>
                <span className="text-[#8C847A]">
                  Last updated {formatDateTime(order.updated_at)}
                </span>
              </div>

              <OrderTimeline order={order} />

              <div className="rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2]/60 p-4">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8C847A]">
                  Items in this order
                </p>
                <div className="divide-y divide-[#EFE8DC]">
                  {order.items.map((item, idx) => (
                    <div
                      key={`${item.name}-${idx}`}
                      className="flex items-center justify-between py-1.5 text-xs"
                    >
                      <span className="text-[#1F1D1A]">
                        <strong>{item.quantity}×</strong> {item.name}
                      </span>
                      <span className="font-semibold text-[#5C564E]">
                        {formatInr(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Restaurant Details */}
              <div className="rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#8C847A]">
                      <Store className="h-3.5 w-3.5 text-[#EA580C]" />
                      Restaurant
                    </p>
                    <p className="mt-1 text-sm font-bold text-[#1F1D1A]">
                      {order.restaurant.name}
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[#5C564E]">
                      <MapPin className="h-3 w-3 text-[#8C847A]" />
                      {order.restaurant.cuisine} · {order.restaurant.city}
                    </p>
                  </div>
                  {restaurantInfo ? (
                    <div className="flex flex-col items-end gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          restaurantInfo.is_open
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {restaurantInfo.is_open ? 'Open Now' : 'Closed'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F1D1A]">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                        {restaurantInfo.rating.toFixed(1)}
                      </span>
                    </div>
                  ) : null}
                </div>
                {restaurantInfo?.open_hours ? (
                  <p className="mt-2 text-[11px] text-[#8C847A]">
                    Hours: {restaurantInfo.open_hours}
                  </p>
                ) : null}
              </div>

              {/* Order Info Grid */}
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-2xl border border-[#EFE8DC] bg-white p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8C847A]">
                    Ordered On
                  </p>
                  <p className="mt-1 font-semibold text-[#1F1D1A]">
                    {formatDateTime(order.created_at)}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#EFE8DC] bg-white p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8C847A]">
                    Estimated ETA
                  </p>
                  <p className="mt-1 font-semibold text-[#1F1D1A]">
                    {order.eta.total_minutes} min
                  </p>
                </div>
                <div className="col-span-2 rounded-2xl border border-[#EFE8DC] bg-white p-3 sm:col-span-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#8C847A]">
                    Status
                  </p>
                  <p className="mt-1 font-semibold text-[#1F1D1A]">
                    {ORDER_STATUS_LABELS[order.status]}
                  </p>
                </div>
              </div>

              {/* Complete Item Breakdown */}
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8C847A]">
                  Item Breakdown ({order.items.reduce((acc, i) => acc + i.quantity, 0)} items)
                </p>
                <div className="divide-y divide-[#EFE8DC] rounded-2xl border border-[#E8E0D5] bg-white px-4">
                  {order.items.map((item, idx) => (
                    <div
                      key={`${item.name}-${idx}`}
                      className="flex items-start justify-between gap-3 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#1F1D1A]">
                          {item.quantity}× {item.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <VegBadge vegType={item.veg_type} />
                          {item.jain_friendly ? <JainBadge /> : null}
                          <span className="text-[11px] text-[#8C847A]">
                            {formatInr(item.unit_price)} each
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 font-bold text-[#1F1D1A]">
                        {formatInr(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bill Summary */}
              <div className="space-y-2 rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2]/60 p-4 text-sm">
                <div className="flex justify-between text-[#5C564E]">
                  <span>Subtotal</span>
                  <span>{formatInr(order.subtotal)}</span>
                </div>
                <div className="flex justify-between text-[#5C564E]">
                  <span>Delivery fee</span>
                  <span>{formatInr(order.delivery_fee)}</span>
                </div>
                <div className="flex justify-between text-[#5C564E]">
                  <span>Taxes ({Math.round(order.tax_rate * 100)}%)</span>
                  <span>{formatInr(order.taxes)}</span>
                </div>
                <div className="flex justify-between border-t border-[#E8E0D5] pt-2.5 text-base font-bold text-[#1F1D1A]">
                  <span>Final Total</span>
                  <span>{formatInr(order.total)}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#EFE8DC] bg-white px-6 py-4">
          {order.can_cancel ? (
            <button
              type="button"
              onClick={() => onRequestCancel(order)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              Cancel Order
            </button>
          ) : null}

          {isEligibleReorder ? (
            <button
              type="button"
              onClick={() => onReorder(order)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#EA580C] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#C2410C] disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              {busy ? 'Adding to Cart...' : 'Reorder'}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl border border-[#E8E0D5] bg-white px-4 py-2.5 text-xs font-semibold text-[#5C564E] transition hover:bg-[#FAF7F2]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
