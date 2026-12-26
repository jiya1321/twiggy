import { AlertTriangle, X } from 'lucide-react';
import { formatInr } from '../lib/format';
import type { Order } from '../types/api';

interface CancelOrderModalProps {
  order: Order | null;
  busy: boolean;
  onKeep: () => void;
  onConfirmCancel: (orderId: string) => void;
}

export function CancelOrderModal({
  order,
  busy,
  onKeep,
  onConfirmCancel,
}: CancelOrderModalProps) {
  if (!order) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-order-title"
    >
      <div className="w-full max-w-md rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <button
            type="button"
            onClick={onKeep}
            disabled={busy}
            className="rounded-xl p-1.5 text-[#8C847A] hover:bg-[#F4EFE6] hover:text-[#1F1D1A] disabled:opacity-40"
            aria-label="Close cancel confirmation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <h2
          id="cancel-order-title"
          className="mt-4 text-xl font-bold text-[#1F1D1A]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Cancel this order?
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[#5C564E]">
          Are you sure you want to cancel your order from{' '}
          <strong className="text-[#1F1D1A]">{order.restaurant.name}</strong> totaling{' '}
          <strong className="text-[#1F1D1A]">{formatInr(order.total)}</strong>?
        </p>

        <div className="mt-3 rounded-2xl border border-[#EFE8DC] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-[#5C564E]">
          <span className="font-semibold text-[#1F1D1A]">Order ID:</span>{' '}
          <span className="font-mono">{order.order_id}</span>
        </div>

        <div className="mt-6 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onKeep}
            disabled={busy}
            className="flex-1 rounded-2xl border border-[#E8E0D5] bg-white px-4 py-2.5 text-sm font-semibold text-[#1F1D1A] transition hover:bg-[#FAF7F2] disabled:opacity-50"
          >
            Keep Order
          </button>
          <button
            type="button"
            onClick={() => onConfirmCancel(order.order_id)}
            disabled={busy}
            className="flex-1 rounded-2xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {busy ? 'Cancelling...' : 'Yes, Cancel Order'}
          </button>
        </div>
      </div>
    </div>
  );
}
