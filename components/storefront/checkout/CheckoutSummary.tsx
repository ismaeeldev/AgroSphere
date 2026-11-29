"use client";

import { forwardRef } from "react";
import Link from "next/link";
import { AlertTriangle, Leaf, Loader2, Minus, Plus, Tag, X } from "lucide-react";
import { stockConflictMessage, type StockConflictItem } from "@/lib/checkout/shared";
import { formatMoney } from "@/context/CartContext";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// Module 7.6 — the order-summary card (UI Reference: rounded-xl border bg-card p-4 shadow-sm).
// Line items -> divider -> discount-code input / applied chip -> subtotal -> discount line (only
// once applied) -> tax placeholder -> estimated total. A line flagged by the server's
// insufficient_stock response gets border-destructive bg-destructive/5, its own message and its own
// quantity control; every other line is left untouched.

export const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export type SummaryLine = {
  productId: string;
  name: string;
  image: string;
  price: number;
  currency: string;
  quantity: number;
  stock: number;
  /** Module 12.4 (display only): volume-tier unit price at this quantity, null when none. */
  volumeUnitPrice?: number | null;
  tiers?: { minQty: number; price: number }[];
};

export type SummaryBundle = { bundleId: string; name: string; unitPrice: number; currency: string; quantity: number };

export type DiscountState =
  | { kind: "idle"; error: string | null }
  | { kind: "applying" }
  | { kind: "applied"; code: string; amountOff: number; total?: number; reductions?: Record<string, "coupon" | "volume" | "none"> };

type Props = {
  lines: SummaryLine[];
  /** Module 12.3 bundle lines (read-only here; edited in /cart). Counted in the subtotal. */
  bundles?: SummaryBundle[];
  currency: string;
  conflicts: Record<string, StockConflictItem>;
  busyLineId: string | null;
  locked: boolean;
  onAdjust: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  discount: DiscountState;
  discountInput: string;
  onDiscountInput: (v: string) => void;
  onApplyDiscount: () => void;
  onRemoveDiscount: () => void;
};

/** Unit price shown for a line: the volume price unless the server said the coupon won that line. */
function unitFor(l: SummaryLine, discount: DiscountState): number {
  const r = discount.kind === "applied" ? discount.reductions?.[l.productId] : undefined;
  if (r === "coupon") return l.price;
  return l.volumeUnitPrice ?? l.price;
}

function lineTotal(l: SummaryLine, discount: DiscountState): number {
  return (Math.round(unitFor(l, discount) * 100) * l.quantity) / 100;
}

function noteFor(l: SummaryLine, discount: DiscountState): string | null {
  if (discount.kind !== "applied" || l.volumeUnitPrice == null) return null;
  const r = discount.reductions?.[l.productId];
  if (r === "volume") return "Volume pricing applied (better than your discount code for this item)";
  if (r === "coupon") return "Discount code applied (better than volume pricing for this item)";
  return null;
}

export const CheckoutSummary = forwardRef<HTMLElement, Props>(function CheckoutSummary(
  {
    lines,
    bundles = [],
    currency,
    conflicts,
    busyLineId,
    locked,
    onAdjust,
    onRemove,
    discount,
    discountInput,
    onDiscountInput,
    onApplyDiscount,
    onRemoveDiscount,
  },
  ref
) {
  const baseSubtotal =
    (lines.reduce((s, l) => s + Math.round(unitFor(l, discount) * 100) * l.quantity, 0) +
      bundles.reduce((s, b) => s + Math.round(b.unitPrice * 100) * b.quantity, 0)) /
    100;
  const subtotal = baseSubtotal;
  const amountOff = discount.kind === "applied" ? Math.min(discount.amountOff, subtotal) : 0;
  const total = Math.max(0, Math.round((subtotal - amountOff) * 100) / 100);
  const conflictCount = Object.keys(conflicts).length;
  const discountError = discount.kind === "idle" ? discount.error : null;

  return (
    <section
      ref={ref}
      aria-labelledby="order-summary-heading"
      tabIndex={-1}
      className="rounded-3xl border bg-card p-5 text-card-foreground shadow-[0_18px_40px_-24px_rgb(15_23_42/0.28)] outline-none sm:p-6"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="order-summary-heading" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
          Order summary
          <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold tabular-nums text-primary-ink">{lines.length + bundles.length}</span>
        </h2>
        <Link href="/cart" className={`rounded text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline ${FOCUS_RING}`}>
          Edit cart
        </Link>
      </div>

      {conflictCount > 0 && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {conflictCount === 1
            ? "One item no longer has enough stock. Update it below to continue."
            : `${conflictCount} items no longer have enough stock. Update them below to continue.`}
        </p>
      )}

      <ul className="mt-4 flex flex-col gap-3">
        {lines.map((l) => {
          const conflict = conflicts[l.productId];
          const busy = busyLineId === l.productId;
          const ceiling = conflict ? conflict.available : l.stock;
          return (
            <li
              key={l.productId}
              className={`rounded-2xl border p-2.5 transition-colors ${
                conflict ? "border-destructive bg-destructive/5" : "border-transparent"
              }`}
            >
              <div className="flex gap-3">
                <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted/60 shadow-sm">
                  {l.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- remote tenant images (Cloudinary), same as the cart's CartItem
                    <img src={deliveryImageUrl(l.image, 128) ?? l.image} alt="" width={64} height={64} loading="lazy" className="size-full object-cover" />
                  ) : (
                    <Leaf className="size-6 text-muted-foreground" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words text-sm font-medium leading-snug">{l.name}</p>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(lineTotal(l, discount), l.currency)}</p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Qty {l.quantity} × {formatMoney(unitFor(l, discount), l.currency)}
                    {l.volumeUnitPrice != null && unitFor(l, discount) === l.volumeUnitPrice ? " (volume price)" : ""}
                  </p>
                  {noteFor(l, discount) && <p className="mt-0.5 text-xs text-muted-foreground">{noteFor(l, discount)}</p>}
                </div>
              </div>

              {conflict && (
                <div className="mt-2.5 flex flex-col gap-2 border-t border-destructive/20 pt-2.5">
                  <p className="text-sm font-medium text-destructive" id={`conflict-${l.productId}`}>
                    {stockConflictMessage(conflict)}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {conflict.available > 0 && conflict.reason !== "unavailable" ? (
                      <div
                        className="flex items-center gap-1 rounded-full border bg-background p-0.5"
                        role="group"
                        aria-label={`Quantity of ${l.name}`}
                        aria-describedby={`conflict-${l.productId}`}
                      >
                        <button
                          type="button"
                          onClick={() => onAdjust(l.productId, Math.min(l.quantity - 1, ceiling))}
                          disabled={busy || locked || l.quantity <= 1}
                          aria-label={`Decrease quantity of ${l.name}`}
                          className={`flex size-11 items-center justify-center rounded-full hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                        >
                          <Minus className="size-4" aria-hidden="true" />
                        </button>
                        <span className="w-8 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                          {busy ? <Loader2 className="mx-auto size-4 animate-spin" aria-label="Updating" /> : l.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAdjust(l.productId, l.quantity + 1)}
                          disabled={busy || locked || l.quantity >= ceiling}
                          aria-label={`Increase quantity of ${l.name}`}
                          className={`flex size-11 items-center justify-center rounded-full hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-1">
                      {conflict.available > 0 && conflict.reason !== "unavailable" && l.quantity > conflict.available && (
                        <button
                          type="button"
                          onClick={() => onAdjust(l.productId, conflict.available)}
                          disabled={busy || locked}
                          className={`min-h-11 rounded-md px-3 text-sm font-semibold text-foreground underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                        >
                          Set to {conflict.available}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemove(l.productId)}
                        disabled={busy || locked}
                        className={`min-h-11 rounded-md px-3 text-sm font-medium text-destructive underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {bundles.map((b) => (
          <li key={`bundle-${b.bundleId}`} className="rounded-lg border border-transparent p-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words text-sm font-medium leading-snug">{b.name} (bundle)</p>
              <p className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney((Math.round(b.unitPrice * 100) * b.quantity) / 100, b.currency)}</p>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Qty {b.quantity} × {formatMoney(b.unitPrice, b.currency)}
            </p>
          </li>
        ))}
      </ul>

      <div className="my-4 h-px bg-border" />

      {/* Discount code — validated (never redeemed) on Apply; re-validated server-side on Pay Now. */}
      {discount.kind === "applied" ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">Discount code</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-sm font-semibold text-success-ink">
            <Tag className="size-3.5" aria-hidden="true" />
            {discount.code}
            <button
              type="button"
              onClick={onRemoveDiscount}
              disabled={locked}
              aria-label={`Remove discount code ${discount.code}`}
              className={`-mr-1 ml-0.5 flex size-6 max-md:min-h-11 max-md:min-w-11 items-center justify-center rounded-full hover:bg-success/20 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        </div>
      ) : (
        <div>
          <label htmlFor="discount-code" className="text-sm font-medium">
            Discount code
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="discount-code"
              value={discountInput}
              onChange={(e) => onDiscountInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onApplyDiscount();
                }
              }}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={64}
              placeholder="e.g. HARVEST10"
              disabled={discount.kind === "applying" || locked}
              aria-invalid={discountError ? true : undefined}
              aria-describedby={discountError ? "discount-error" : undefined}
              className={`h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base uppercase placeholder:normal-case placeholder:text-muted-foreground aria-invalid:border-destructive disabled:opacity-50 sm:text-sm ${FOCUS_RING}`}
            />
            <button
              type="button"
              onClick={onApplyDiscount}
              disabled={discount.kind === "applying" || locked || discountInput.trim() === ""}
              className={`inline-flex h-11 min-w-20 items-center justify-center rounded-lg border bg-background px-4 text-sm font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
            >
              {discount.kind === "applying" ? <Loader2 className="size-4 animate-spin" aria-label="Checking code" /> : "Apply"}
            </button>
          </div>
          {discountError && (
            <p id="discount-error" role="alert" className="mt-1.5 text-sm text-destructive">
              {discountError}
            </p>
          )}
        </div>
      )}

      <dl className="mt-4 flex flex-col gap-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Subtotal</dt>
          <dd className="tabular-nums">{formatMoney(subtotal, currency)}</dd>
        </div>
        {discount.kind === "applied" && (
          <div className="flex justify-between gap-3 font-medium text-foreground">
            <dt>Discount ({discount.code})</dt>
            <dd className="tabular-nums">−{formatMoney(amountOff, currency)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Tax</dt>
          <dd className="text-muted-foreground">Calculated at payment</dd>
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-3 border-t pt-3">
          <dt className="font-semibold">Estimated total</dt>
          <dd key={total.toFixed(2)} className="animate-in fade-in-0 slide-in-from-bottom-1 text-2xl font-extrabold tabular-nums duration-300 motion-reduce:animate-none">{formatMoney(total, currency)}</dd>
        </div>
      </dl>
    </section>
  );
});
