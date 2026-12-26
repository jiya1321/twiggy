import { Check, CheckCircle2, ChefHat, ClipboardCheck, Home, Receipt, Truck, XCircle } from 'lucide-react';
import { formatDateTime } from '../lib/format';
import type { Order, OrderStatus } from '../types/api';

export const LIFECYCLE_STEPS: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

const STEP_DESCRIPTIONS: Record<Exclude<OrderStatus, 'CANCELLED'>, string> = {
  PLACED: 'Your order has been received.',
  ACCEPTED: 'The restaurant accepted your order.',
  PREPARING: 'Your food is being freshly prepared.',
  OUT_FOR_DELIVERY: 'Your order is on its way to you.',
  DELIVERED: 'Delivered. Enjoy your meal!',
};

function StepIcon({ status }: { status: Exclude<OrderStatus, 'CANCELLED'> }) {
  switch (status) {
    case 'PLACED':
      return <Receipt className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'ACCEPTED':
      return <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'PREPARING':
      return <ChefHat className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'OUT_FOR_DELIVERY':
      return <Truck className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'DELIVERED':
      return <Home className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

interface OrderTimelineProps {
  order: Order;
  compact?: boolean;
}

/**
 * Customer-facing visual progress timeline for an order's actual backend lifecycle.
 */
export function OrderTimeline({ order, compact = false }: OrderTimelineProps) {
  if (order.status === 'CANCELLED') {
    return (
      <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <div>
          <p className="font-bold">Order Cancelled</p>
          <p className="mt-0.5 text-red-700/90">
            Cancelled{order.cancelled_at ? ` on ${formatDateTime(order.cancelled_at)}` : ''}.
            You can reorder eligible items anytime.
          </p>
        </div>
      </div>
    );
  }

  const currentIdx = Math.max(0, LIFECYCLE_STEPS.indexOf(order.status));
  const timestampByStatus = new Map<OrderStatus, string>();
  for (const entry of order.status_history) {
    timestampByStatus.set(entry.status, entry.timestamp);
  }

  if (compact) {
    return (
      <div className="overflow-x-auto pb-1">
        <div className="flex min-w-[400px] items-start justify-between">
          {LIFECYCLE_STEPS.map((step, idx) => {
            const isPast = idx < currentIdx;
            const isCurrent = idx === currentIdx;
            const isDone = idx <= currentIdx;
            return (
              <div key={step} className="flex flex-1 items-start last:flex-none">
                <div className="flex flex-col items-center">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition ${
                      isCurrent && order.status !== 'DELIVERED'
                        ? 'bg-[#EA580C] text-white ring-4 ring-orange-500/20'
                        : isDone
                          ? 'bg-[#EA580C] text-white'
                          : 'bg-[#F4EFE6] text-[#9A9186]'
                    }`}
                  >
                    {isPast || order.status === 'DELIVERED' ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <span
                    className={`mt-1.5 whitespace-nowrap text-[10px] ${
                      isCurrent
                        ? 'font-bold text-[#C2410C]'
                        : isDone
                          ? 'font-semibold text-[#1F1D1A]'
                          : 'font-medium text-[#9A9186]'
                    }`}
                  >
                    {ORDER_STATUS_LABELS[step]}
                  </span>
                </div>
                {idx < LIFECYCLE_STEPS.length - 1 ? (
                  <div
                    className={`mx-2 mt-3 h-0.5 flex-1 rounded-full ${
                      idx < currentIdx ? 'bg-[#EA580C]' : 'bg-[#EAE2D6]'
                    }`}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Full vertical timeline with timestamps and clear current-stage highlight.
  return (
    <div className="space-y-4">
      {order.status === 'DELIVERED' ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <div>
            <p className="font-bold">Delivered Successfully</p>
            <p className="mt-0.5 text-emerald-800/90">
              Completed on {formatDateTime(timestampByStatus.get('DELIVERED') ?? order.updated_at)}.
              Hope you enjoy your meal!
            </p>
          </div>
        </div>
      ) : null}

      <ol className="space-y-0" aria-label="Order progress timeline">
      {LIFECYCLE_STEPS.map((step, idx) => {
        const typedStep = step as Exclude<OrderStatus, 'CANCELLED'>;
        const isPast = idx < currentIdx;
        const isCurrent = idx === currentIdx;
        const isDone = idx <= currentIdx;
        const ts = timestampByStatus.get(step);
        const isLast = idx === LIFECYCLE_STEPS.length - 1;

        return (
          <li key={step} className="relative flex gap-3.5 pb-4 last:pb-0">
            {!isLast ? (
              <span
                className={`absolute top-8 bottom-0 left-[15px] w-0.5 rounded-full ${
                  isPast ? 'bg-[#EA580C]' : 'bg-[#EAE2D6]'
                }`}
                aria-hidden="true"
              />
            ) : null}

            <span
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 transition ${
                isCurrent && order.status !== 'DELIVERED'
                  ? 'border-[#EA580C] bg-[#EA580C] text-white ring-4 ring-orange-500/20'
                  : isDone
                    ? 'border-[#EA580C] bg-[#FFF1E6] text-[#EA580C]'
                    : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#A89E92]'
              }`}
            >
              {isPast || order.status === 'DELIVERED' ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <StepIcon status={typedStep} />
              )}
            </span>

            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p
                    className={`text-sm ${
                      isCurrent
                        ? 'font-bold text-[#1F1D1A]'
                        : isDone
                          ? 'font-semibold text-[#1F1D1A]'
                          : 'font-medium text-[#8C847A]'
                    }`}
                  >
                    {ORDER_STATUS_LABELS[step]}
                  </p>
                  {isCurrent && order.status !== 'DELIVERED' ? (
                    <span className="rounded-full bg-[#FFF1E6] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#C2410C]">
                      Current Stage
                    </span>
                  ) : null}
                </div>
                {ts ? (
                  <span className="text-[11px] font-medium text-[#8C847A]">
                    {formatDateTime(ts)}
                  </span>
                ) : null}
              </div>
              <p
                className={`mt-0.5 text-xs ${
                  isDone ? 'text-[#5C564E]' : 'text-[#A89E92]'
                }`}
              >
                {STEP_DESCRIPTIONS[typedStep]}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
    </div>
  );
}
