"use client";

import React from "react";
import { Minus, Package, Plus, Trash2, TriangleAlert } from "lucide-react";
import { formatMoney } from "@/context/CartContext";
import type { CartBundleView } from "@/lib/bundles/server";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// Module 12.3 - bundle lines on the /cart page. One card per BundleCartItem: bundle name + "Bundle"
// tag, the included products (quantity x name), the Bundle.price (never the constituent sum), a
// quantity stepper and Remove. When a constituent is out of stock / archived the card shows an
// availability warning and checkout is blocked (see bundleLinesBlockCheckout).

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const STEP_BTN = `flex h-9 w-9 items-center justify-center rounded-full bg-card text-foreground shadow-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none max-md:min-h-11 max-md:min-w-11 ${FOCUS_RING}`;

export function bundleLineTotal(l: Pick<CartBundleView, "unitPrice" | "quantity">): number {
  return (Math.round(l.unitPrice * 100) * l.quantity) / 100;
}
export function bundleLinesTotal(lines: CartBundleView[]): number {
  return lines.reduce((s, l) => s + Math.round(l.unitPrice * 100) * l.quantity, 0) / 100;
}
export function bundleLinesBlockCheckout(lines: CartBundleView[]): boolean {
  return lines.some((l) => !l.available);
}

function warningText(l: CartBundleView): string | null {
  if (l.available) return null;
  if (l.reason === "inactive") return "This bundle is no longer available. Remove it to continue.";
  const names = l.blockingNames.length > 0 ? l.blockingNames.join(", ") : "A product in this bundle";
  if (l.maxUnits > 0) return `Only ${l.maxUnits} of this bundle can be supplied right now (${names} is running short). Reduce the quantity to continue.`;
  if (l.reason === "needs_attention") return `${names} is no longer available, so this bundle cannot be ordered right now. Remove it or check back later.`;
  return `${names} is out of stock, so this bundle cannot be ordered right now. Remove it or check back later.`;
}

export function BundleCartLineCard({
  line,
  pending = false,
  error = null,
  onQuantity,
  onRemove,
}: {
  line: CartBundleView;
  pending?: boolean;
  error?: string | null;
  onQuantity: (bundleId: string, quantity: number) => void;
  onRemove: (bundleId: string) => void;
}) {
  const warning = warningText(line);
  const atMax = line.maxUnits > 0 && line.quantity >= line.maxUnits;
  const canIncrease = !pending && line.available && !atMax;
  const canDecrease = !pending && line.quantity > 1;
  const headingId = `bundle-line-${line.bundleId}`;
  return (
    <li
      data-testid="bundle-cart-line"
      aria-labelledby={headingId}
      className="relative flex flex-col items-start gap-4 rounded-2xl border border-border/60 bg-card p-4 shadow-sm sm:flex-row sm:items-center"
    >
      <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
        {line.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- tenant images are remote (same as the product lines)
          <img src={deliveryImageUrl(line.image, 96) ?? line.image} alt={line.name} width={96} height={96} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <Package className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
        )}
      </div>

      <div className="flex w-full min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={headingId} className="break-words text-lg font-bold text-foreground">
              {line.name}
            </h3>
            <span className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-primary-ink">
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              Bundle
            </span>
          </div>
          <div className="shrink-0 text-right">
            <p className="font-bold text-foreground">{formatMoney(bundleLineTotal(line), line.currency)}</p>
            {line.quantity > 1 && <p className="text-xs text-muted-foreground">{formatMoney(line.unitPrice, line.currency)} each</p>}
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Included</p>
          <ul className="list-disc pl-5 text-sm text-foreground" aria-label={`Products included in ${line.name}`}>
            {line.constituents.map((c) => (
              <li key={c.productId}>
                {c.quantity * line.quantity} x {c.name}
              </li>
            ))}
          </ul>
        </div>

        {warning && (
          <p role="alert" data-testid="bundle-line-warning" className="mt-1 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-sm font-medium text-destructive">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{warning}</span>
          </p>
        )}
        {error && !warning && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        <div className="mt-3 flex w-full items-center justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex w-fit items-center gap-3 rounded-full border border-border bg-muted p-1">
              <button
                type="button"
                onClick={() => onQuantity(line.bundleId, line.quantity - 1)}
                disabled={!canDecrease}
                aria-label={`Decrease quantity of ${line.name}`}
                className={STEP_BTN}
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="w-6 text-center font-bold text-foreground" aria-live="polite">
                <span className="sr-only">Quantity </span>
                {line.quantity}
              </span>
              <button
                type="button"
                onClick={() => onQuantity(line.bundleId, line.quantity + 1)}
                disabled={!canIncrease}
                aria-label={`Increase quantity of ${line.name}`}
                className={STEP_BTN}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {atMax && line.available && <p className="text-xs font-semibold text-muted-foreground">Max available: {line.maxUnits}</p>}
          </div>
          <button
            type="button"
            onClick={() => onRemove(line.bundleId)}
            disabled={pending}
            aria-label={`Remove ${line.name} from cart`}
            className={`rounded-full p-2.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50 max-md:min-h-11 max-md:min-w-11 ${FOCUS_RING}`}
          >
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
}

export function BundleCartLines({
  lines,
  pendingId = null,
  errors = {},
  onQuantity,
  onRemove,
}: {
  lines: CartBundleView[];
  pendingId?: string | null;
  errors?: Record<string, string>;
  onQuantity: (bundleId: string, quantity: number) => void;
  onRemove: (bundleId: string) => void;
}) {
  if (lines.length === 0) return null;
  return (
    <ul aria-label="Bundles in your cart" className="flex flex-col gap-4">
      {lines.map((l) => (
        <BundleCartLineCard key={l.bundleId} line={l} pending={pendingId === l.bundleId} error={errors[l.bundleId] ?? null} onQuantity={onQuantity} onRemove={onRemove} />
      ))}
    </ul>
  );
}
