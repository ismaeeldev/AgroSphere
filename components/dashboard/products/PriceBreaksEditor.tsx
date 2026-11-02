"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_PRICE_BREAKS_PER_PRODUCT, percentToTierPrice, savingsPercent } from "@/lib/pricing/volume-pricing";

// Module 12.4 (SRS 3.14.10) - Pricing section of the product edit page. Repeatable tier rows with a
// percent-off / absolute-price segmented choice and a live resolved-price readout. Server validation
// errors render inline under the offending row (never a toast). Server is authoritative.
type Mode = "percent" | "absolute";
interface Row {
  minQty: string;
  mode: Mode;
  value: string;
}
interface FieldError {
  index: number;
  field: string;
  message: string;
}
type State = { kind: "loading" } | { kind: "locked"; plan: string } | { kind: "error"; message: string } | { kind: "ready" };

const resolve = (base: number, r: Row): number | null => {
  const v = Number(r.value);
  if (!r.value.trim() || !Number.isFinite(v) || v <= 0) return null;
  return r.mode === "percent" ? (v >= 100 ? null : percentToTierPrice(base, v)) : Math.round(v * 100) / 100;
};

export function PriceBreaksEditor({ productId }: { productId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [base, setBase] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/price-breaks`);
      if (res.status === 403) {
        const j = (await res.json().catch(() => ({}))) as { error?: string; requiredPlan?: string };
        if (j.error === "plan_upgrade_required") return setState({ kind: "locked", plan: j.requiredPlan ?? "standard" });
      }
      if (!res.ok) return setState({ kind: "error", message: "We couldn't load the pricing tiers." });
      const j = (await res.json()) as { basePrice: number; priceBreaks: { minQty: number; price: number }[] };
      setBase(j.basePrice);
      setRows(j.priceBreaks.map((t) => ({ minQty: String(t.minQty), mode: "absolute" as Mode, value: t.price.toFixed(2) })));
      setState({ kind: "ready" });
    } catch {
      setState({ kind: "error", message: "We couldn't load the pricing tiers." });
    }
  }, [productId]);

  useEffect(() => {
    // Async fetch; state is set only after the awaited response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const update = (i: number, patch: Partial<Row>) => {
    setSaved(false);
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  };
  const add = () => {
    setSaved(false);
    const last = rows[rows.length - 1];
    setRows([...rows, { minQty: String(last ? (Number(last.minQty) || 1) * 2 : 10), mode: "percent", value: "" }]);
  };
  const remove = (i: number) => {
    if (!window.confirm("Remove this price tier?")) return;
    setSaved(false);
    setRows((rs) => rs.filter((_, idx) => idx !== i));
  };

  async function save() {
    setSaving(true);
    setErrors([]);
    setSaved(false);
    const payload = rows.map((r) => ({ minQty: Number(r.minQty), price: resolve(base, r) ?? NaN }));
    const local: FieldError[] = [];
    payload.forEach((p, index) => {
      if (!Number.isFinite(p.price)) local.push({ index, field: "price", message: "Enter a valid value." });
    });
    if (local.length) {
      setErrors(local);
      setSaving(false);
      return;
    }
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/price-breaks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceBreaks: payload }),
      });
      if (res.ok) setSaved(true);
      else {
        const j = (await res.json().catch(() => ({}))) as { errors?: FieldError[]; message?: string };
        setErrors(j.errors ?? [{ index: 0, field: "tiers", message: j.message ?? "Couldn't save the tiers." }]);
      }
    } catch {
      setErrors([{ index: 0, field: "tiers", message: "Network error - nothing was saved. Try again." }]);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="pricing-tiers-h" className="mt-8 rounded-lg border border-border bg-card p-4 text-card-foreground sm:p-6">
      <h2 id="pricing-tiers-h" className="text-lg font-semibold">
        Volume pricing
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Lower the per-unit price as the quantity in a customer&apos;s cart grows. Applied automatically at checkout.
      </p>
      {state.kind === "loading" && (
        <div className="mt-4 space-y-2" aria-busy="true">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      )}
      {state.kind === "locked" && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Volume pricing is available on the {state.plan} plan and above. Upgrade to set price tiers.
        </p>
      )}
      {state.kind === "error" && (
        <div className="mt-4 flex items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => { setState({ kind: "loading" }); void load(); }}>
            Retry
          </Button>
        </div>
      )}
      {state.kind === "ready" && (
        <div className="mt-4">
          {rows.length === 0 && <p className="text-sm text-muted-foreground">No tiers yet - click &apos;Add tier&apos; to start.</p>}
          <ul className="space-y-3">
            {rows.map((r, i) => {
              const price = resolve(base, r);
              const rowErrors = errors.filter((e) => e.index === i);
              return (
                <li key={i} className="space-y-1">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                    <label className="sr-only" htmlFor={`pb-q-${i}`}>
                      Tier {i + 1} minimum quantity
                    </label>
                    <Input
                      id={`pb-q-${i}`}
                      inputMode="numeric"
                      className="min-h-11 sm:w-28"
                      value={r.minQty}
                      onChange={(e) => update(i, { minQty: e.target.value })}
                      aria-invalid={rowErrors.some((e) => e.field === "minQty")}
                    />
                    <div role="radiogroup" aria-label={`Tier ${i + 1} pricing mode`} className="flex rounded-md border border-border">
                      {(["percent", "absolute"] as Mode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          role="radio"
                          aria-checked={r.mode === m}
                          onClick={() => update(i, { mode: m, value: "" })}
                          className={`min-h-11 min-w-11 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${r.mode === m ? "bg-primary text-primary-foreground" : "bg-card text-foreground"}`}
                        >
                          {m === "percent" ? "% off" : "Price"}
                        </button>
                      ))}
                    </div>
                    <label className="sr-only" htmlFor={`pb-v-${i}`}>
                      Tier {i + 1} {r.mode === "percent" ? "percent off" : "unit price"}
                    </label>
                    <Input
                      id={`pb-v-${i}`}
                      inputMode="decimal"
                      className="min-h-11 sm:w-32"
                      value={r.value}
                      onChange={(e) => update(i, { value: e.target.value })}
                      aria-invalid={rowErrors.some((e) => e.field === "price")}
                    />
                    <p className="text-sm text-muted-foreground sm:flex-1" aria-live="polite">
                      {price !== null
                        ? `${r.minQty || "?"}+ units: ${price.toFixed(2)} each${savingsPercent(base, price) > 0 ? ` (Save ${savingsPercent(base, price)}%)` : ""}`
                        : "Enter a value"}
                    </p>
                    <Button type="button" variant="ghost" className="min-h-11 min-w-11" aria-label={`Remove tier ${i + 1}`} onClick={() => remove(i)}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  {rowErrors.map((e, k) => (
                    <p key={k} role="alert" className="text-sm text-destructive">
                      {e.message}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" className="min-h-11" onClick={add} disabled={rows.length >= MAX_PRICE_BREAKS_PER_PRODUCT}>
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              Add tier
            </Button>
            <Button type="button" className="min-h-11" onClick={() => void save()} disabled={saving}>
              {saving ? "Saving..." : "Save tiers"}
            </Button>
            {saved && (
              <p role="status" className="text-sm text-muted-foreground">
                Saved.
              </p>
            )}
          </div>
          {errors.some((e) => e.field === "tiers") && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {errors.find((e) => e.field === "tiers")?.message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
