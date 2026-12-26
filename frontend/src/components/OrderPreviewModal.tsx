import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { OrderPreview } from '../types/api';
import { formatInr } from '../lib/format';

interface OrderPreviewModalProps {
  preview: OrderPreview | null;
  placing: boolean;
  error: string | null;
  onClose: () => void;
  onConfirmPlace: (confirmationId: string, highValueConfirmationId?: string) => void;
}

export function OrderPreviewModal({
  preview,
  placing,
  error,
  onClose,
  onConfirmPlace,
}: OrderPreviewModalProps) {
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [highValueStep, setHighValueStep] = useState(false);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    setConfirmChecked(false);
    setHighValueStep(false);
    setHighValueChecked(false);
  }, [preview?.confirmation_id]);

  useEffect(() => {
    if (!preview) return;
    const update = () => {
      const diff = Math.max(0, Math.floor((Date.parse(preview.expires_at) - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [preview]);

  if (!preview) return null;

  const isExpired = secondsLeft <= 0;
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const countdown = `${mins}:${String(secs).padStart(2, '0')}`;

  const handlePrimaryAction = () => {
    if (isExpired || placing) return;

    if (preview.requires_high_value_confirmation && !highValueStep) {
      if (!confirmChecked) return;
      setHighValueStep(true);
      return;
    }

    if (preview.requires_high_value_confirmation) {
      if (!highValueChecked) return;
      onConfirmPlace(preview.confirmation_id, preview.high_value_confirmation_id);
      return;
    }

    if (!confirmChecked) return;
    onConfirmPlace(preview.confirmation_id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="preview-modal-title"
              className="text-xl font-bold text-[#1F1D1A]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {highValueStep ? 'Confirm High-Value Order' : 'Order Preview'}
            </h2>
            <p className="mt-0.5 text-xs text-[#5C564E]">
              {preview.restaurant.name} · {preview.restaurant.city}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C847A] hover:bg-[#F4EFE6] hover:text-[#1F1D1A]"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Expiry & ETA bar */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF7F2] px-3 py-1 text-xs font-medium text-[#5C564E]">
            <Clock className="h-3.5 w-3.5 text-[#EA580C]" />
            ETA {preview.eta.total_minutes} min ({preview.eta.prep_minutes}m prep + {preview.eta.travel_minutes}m travel)
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              isExpired ? 'bg-red-100 text-red-700' : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {isExpired ? 'Preview expired' : `Valid for ${countdown}`}
          </span>
        </div>

        {!preview.restaurant.is_open ? (
          <div className="mt-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {preview.restaurant.name} is currently closed and cannot accept new orders.
            </span>
          </div>
        ) : null}

        {/* Items */}
        <div className="mt-4 divide-y divide-[#EFE8DC] rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2]/60 px-4">
          {preview.items.map((item) => (
            <div key={item.dish_id} className="flex items-center justify-between py-2.5 text-sm">
              <span className="text-[#1F1D1A]">
                <span className="font-semibold">{item.quantity}×</span> {item.name}
              </span>
              <span className="font-semibold text-[#1F1D1A]">
                {formatInr(item.line_total)}
              </span>
            </div>
          ))}
        </div>

        {/* Bill Breakdown */}
        <div className="mt-4 space-y-1.5 text-sm">
          <div className="flex justify-between text-[#5C564E]">
            <span>Subtotal</span>
            <span>{formatInr(preview.subtotal)}</span>
          </div>
          <div className="flex justify-between text-[#5C564E]">
            <span>Delivery fee</span>
            <span>{formatInr(preview.delivery_fee)}</span>
          </div>
          <div className="flex justify-between text-[#5C564E]">
            <span>Taxes ({Math.round(preview.tax_rate * 100)}%)</span>
            <span>{formatInr(preview.taxes)}</span>
          </div>
          <div className="flex justify-between border-t border-[#E8E0D5] pt-2.5 text-base font-bold text-[#1F1D1A]">
            <span>Final Total</span>
            <span>{formatInr(preview.total)}</span>
          </div>
        </div>

        {/* Step 1: standard confirmation */}
        {!highValueStep ? (
          <div className="mt-4">
            {preview.requires_high_value_confirmation ? (
              <div className="mb-3 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  This order exceeds <strong>{formatInr(preview.high_value_threshold)}</strong>.
                  An additional second confirmation step is required before placing the order.
                </span>
              </div>
            ) : null}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2] p-3 text-xs text-[#1F1D1A]">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[#EA580C]"
              />
              <span>
                I have reviewed the items, fees, taxes, and final total of{' '}
                <strong>{formatInr(preview.total)}</strong> and explicitly confirm this order.
              </span>
            </label>
          </div>
        ) : (
          /* Step 2: high-value confirmation */
          <div className="mt-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
              <ShieldCheck className="h-5 w-5 text-amber-700" />
              Second Confirmation Required (Above {formatInr(preview.high_value_threshold)})
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-900/85">
              Please double-check the items and final total before placing this order.
            </p>
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs font-medium text-amber-950">
              <input
                type="checkbox"
                checked={highValueChecked}
                onChange={(e) => setHighValueChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[#EA580C]"
              />
              <span>
                Yes, I explicitly confirm placing this high-value order totaling{' '}
                <strong>{formatInr(preview.total)}</strong>.
              </span>
            </label>
          </div>
        )}

        {error ? (
          <div
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
            role="alert"
          >
            {error}
          </div>
        ) : null}

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={highValueStep ? () => setHighValueStep(false) : onClose}
            className="flex-1 rounded-2xl border border-[#E8E0D5] bg-white px-4 py-3 text-sm font-semibold text-[#5C564E] transition hover:bg-[#FAF7F2]"
          >
            {highValueStep ? 'Back' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={handlePrimaryAction}
            disabled={
              isExpired ||
              placing ||
              (highValueStep ? !highValueChecked : !confirmChecked)
            }
            className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#EA580C] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {placing ? (
              'Placing order...'
            ) : preview.requires_high_value_confirmation && !highValueStep ? (
              'Continue to 2nd Confirm'
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Yes, Place Order
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
