import {
  AlertCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { Cart } from '../types/api';
import { formatInr } from '../lib/format';
import { JainBadge, VegBadge } from './VegBadge';

interface CartSidebarProps {
  cart: Cart | null;
  loading: boolean;
  busyDishId: string | null;
  previewLoading: boolean;
  onUpdateQty: (dishId: string, quantity: number) => void;
  onRemoveItem: (dishId: string) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onExplore: () => void;
  onCloseDrawer?: () => void;
}

export function CartSidebar({
  cart,
  loading,
  busyDishId,
  previewLoading,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onPreviewOrder,
  onExplore,
  onCloseDrawer,
}: CartSidebarProps) {
  const isEmpty = !cart || cart.items.length === 0;

  return (
    <aside className="flex h-full flex-col bg-white" aria-label="Shopping cart">
      <div className="flex items-center justify-between border-b border-[#E8E0D5] px-5 py-4">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-5 w-5 text-[#EA580C]" aria-hidden="true" />
          <h2 className="text-base font-bold text-[#1F1D1A]">Your Cart</h2>
          {cart && cart.item_count > 0 ? (
            <span className="rounded-full bg-[#FFF1E6] px-2 py-0.5 text-xs font-bold text-[#C2410C]">
              {cart.item_count}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {!isEmpty ? (
            <button
              type="button"
              onClick={onClearCart}
              className="rounded-lg px-2 py-1 text-xs font-medium text-[#8C847A] transition hover:bg-red-50 hover:text-red-600"
              aria-label="Clear cart"
            >
              Clear
            </button>
          ) : null}
          {onCloseDrawer ? (
            <button
              type="button"
              onClick={onCloseDrawer}
              className="rounded-lg p-1.5 text-[#8C847A] hover:bg-[#F4EFE6] hover:text-[#1F1D1A] xl:hidden"
              aria-label="Close cart"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {loading && !cart ? (
        <div className="space-y-3 p-5">
          {[1, 2].map((n) => (
            <div key={n} className="h-20 animate-pulse rounded-2xl bg-[#F4EFE6]" />
          ))}
        </div>
      ) : isEmpty ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-[#FAF7F2] text-[#C5B9AA]">
            <ShoppingBag className="h-8 w-8" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-[#1F1D1A]">Your cart is empty</p>
          <p className="mt-1 text-xs leading-relaxed text-[#8C847A]">
            Add dishes from Explore Restaurants or ask Twiggy Genie to pick something for you.
          </p>
          <button
            type="button"
            onClick={() => {
              onExplore();
              onCloseDrawer?.();
            }}
            className="mt-5 rounded-xl bg-[#FFF1E6] px-4 py-2 text-xs font-semibold text-[#C2410C] transition hover:bg-[#FFE3CC]"
          >
            Explore Restaurants
          </button>
        </div>
      ) : (
        <>
          {/* Restaurant summary */}
          {cart.restaurant ? (
            <div className="border-b border-[#E8E0D5] bg-[#FAF7F2] px-5 py-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#8C847A]">
                    Ordering from
                  </p>
                  <p className="text-sm font-bold text-[#1F1D1A]">{cart.restaurant.name}</p>
                  <p className="text-xs text-[#5C564E]">
                    {cart.restaurant.cuisine} · {cart.restaurant.city}
                  </p>
                </div>
                {!cart.restaurant.is_open ? (
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                    Closed
                  </span>
                ) : null}
              </div>

              {!cart.restaurant.is_open ? (
                <div className="mt-2 flex items-start gap-1.5 rounded-xl bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>This restaurant is currently closed and cannot accept orders.</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Items */}
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {cart.items.map((item) => {
              const busy = busyDishId === item.dish_id;
              return (
                <div
                  key={item.dish_id}
                  className="rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2]/60 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#1F1D1A]">
                        {item.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <VegBadge vegType={item.veg_type} />
                        {item.jain_friendly ? <JainBadge /> : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.dish_id)}
                      disabled={busy}
                      className="rounded-lg p-1 text-[#9A9186] transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <div className="inline-flex items-center rounded-xl border border-[#DDD4C7] bg-white">
                      <button
                        type="button"
                        onClick={() =>
                          item.quantity <= 1
                            ? onRemoveItem(item.dish_id)
                            : onUpdateQty(item.dish_id, item.quantity - 1)
                        }
                        disabled={busy}
                        className="flex h-7 w-7 items-center justify-center text-[#5C564E] transition hover:text-[#EA580C] disabled:opacity-40"
                        aria-label={`Decrease quantity of ${item.name}`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-bold text-[#1F1D1A]">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                        disabled={busy}
                        className="flex h-7 w-7 items-center justify-center text-[#5C564E] transition hover:text-[#EA580C] disabled:opacity-40"
                        aria-label={`Increase quantity of ${item.name}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-bold text-[#1F1D1A]">
                        {formatInr(item.line_total)}
                      </p>
                      <p className="text-[10px] text-[#8C847A]">
                        {formatInr(item.unit_price)} each
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Subtotal + Preview CTA */}
          <div className="border-t border-[#E8E0D5] bg-white p-5">
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="text-[#5C564E]">Item subtotal</span>
              <span className="font-bold text-[#1F1D1A]">{formatInr(cart.subtotal)}</span>
            </div>
            <p className="mb-4 text-[11px] text-[#8C847A]">
              Delivery fee, taxes, and ETA are calculated on Preview Order.
            </p>

            <button
              type="button"
              onClick={onPreviewOrder}
              disabled={previewLoading}
              className="flex w-full items-center justify-center rounded-2xl bg-[#EA580C] px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {previewLoading ? 'Calculating preview...' : 'Preview Order'}
            </button>
          </div>
        </>
      )}
    </aside>
  );
}
