"use client";

import { useEffect, useId, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { quoteVolumePriceAction } from "@/app/(storefront)/products/[id]/actions";
import { Minus, Plus } from "lucide-react";
import { formatMoney } from "@/context/CartContext";
import { describeVolumeResolution, nextTierNudge, resolveUnitPriceCents, savingsPercent, fromCents, toCents } from "@/lib/pricing/volume-pricing";

// Module 12.4 - live quantity stepper on the product page. Price math is the SAME pure resolver the
// server uses (lib/pricing/volume-pricing.ts); tiers arrive pre-gated by plan from the server page.
// Fixed-height status region => no layout shift when the nudge appears/disappears.
export interface StepperTier {
  minQty: number;
  price: number;
}

export function VolumePriceStepper({
  basePrice,
  currency,
  tiers,
  stock,
  quantity,
  onQuantityChange,
  productId,
}: {
  /** When given, the displayed unit price is re-quoted by the server (debounced, latest-wins). */
  productId?: string;
  basePrice: number;
  currency: string;
  tiers: StepperTier[];
  stock: number;
  quantity: number;
  onQuantityChange: (q: number) => void;
}) {
  const id = useId();
  const max = Math.max(1, Math.min(stock, 999));
  const localCents = resolveUnitPriceCents(basePrice, tiers, quantity, true);
  // Server quote: optimistic local value shows instantly; the authoritative value replaces it.
  const [quote, setQuote] = useState<{ quantity: number; unitCents: number } | null>(null);
  const [pending, setPending] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (!productId) return;
    const mine = ++seq.current;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- flags the debounced quote fetch as in-flight
    setPending(true);
    const t = setTimeout(() => {
      quoteVolumePriceAction(productId, quantity)
        .then((r) => {
          if (seq.current !== mine) return; // a newer quantity owns the display
          if (r.ok) setQuote({ quantity: r.quantity, unitCents: r.unitCents });
          else toast.error(r.message, { duration: TOAST_DURATION.error });
          setPending(false);
        })
        .catch(() => {
          if (seq.current !== mine) return;
          setPending(false);
          toast.error("Couldn't refresh the price - showing the estimated price.", { duration: TOAST_DURATION.error });
        });
    }, 250);
    return () => clearTimeout(t);
  }, [productId, quantity]);
  const unitCents = quote && quote.quantity === quantity ? quote.unitCents : localCents;
  const resolution = describeVolumeResolution(basePrice, tiers, quantity, (n) => formatMoney(n, currency));
  const unit = fromCents(unitCents);
  const atTier = unitCents < toCents(basePrice);
  const save = atTier ? savingsPercent(basePrice, unit) : 0;
  // F-2148: never nudge towards a tier the stock cannot reach (the stepper's ceiling is the stock).
  const nudge = (() => {
    const n = nextTierNudge(tiers, quantity);
    return n && n.minQty <= max ? n : null;
  })();
  const clamp = (n: number) => Math.min(max, Math.max(1, Math.trunc(n) || 1));
  // While the field is focused it shows what the shopper is typing (so it can be emptied and retyped); the quantity itself is only ever a valid number.
  const [draft, setDraft] = useState<string | null>(null);
  const btn =
    "flex size-11 items-center justify-center rounded-full border border-border bg-card text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
  return (
    <div className="flex w-full basis-full flex-col gap-1" data-testid="volume-stepper">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={`${id}-q`} className="text-base font-medium text-foreground">
          Quantity
        </label>
        <div role="group" aria-label="Quantity" className="flex items-center gap-1">
          <button type="button" className={btn} aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => onQuantityChange(clamp(quantity - 1))}>
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <input
            id={`${id}-q`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={draft ?? String(quantity)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, 3);
              setDraft(digits);
              if (digits !== "") onQuantityChange(clamp(Number(digits)));
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") { e.preventDefault(); setDraft(null); onQuantityChange(clamp(quantity + 1)); }
              if (e.key === "ArrowDown") { e.preventDefault(); setDraft(null); onQuantityChange(clamp(quantity - 1)); }
            }}
            className="h-11 w-16 rounded-lg border border-input bg-background text-center text-base tabular-nums outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          />
          <button type="button" className={btn} aria-label="Increase quantity" disabled={quantity >= max} onClick={() => onQuantityChange(clamp(quantity + 1))}>
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p className={`text-base font-semibold tabular-nums text-foreground transition-opacity duration-150 motion-reduce:transition-none ${pending ? "opacity-60" : ""}`} aria-live="polite" aria-atomic="true" aria-busy={pending}>
          {formatMoney(unit, currency)} each{save > 0 ? ` (Save ${save}%)` : ""}
        </p>
      </div>
      <p className="min-h-6 text-sm text-muted-foreground" role="status" aria-live="polite">
        {nudge ? `Add ${nudge.remaining} more to unlock the ${nudge.minQty}-unit price break` : resolution.note ?? "\u00A0"}
      </p>
    </div>
  );
}
