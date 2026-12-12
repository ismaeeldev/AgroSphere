"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { formatMoney } from "./catalog-ui";
import { VOLUME_PRICING_PLAN_COPY, MAX_PRICE_BREAKS_PER_PRODUCT, percentToTierPrice, savingsPercent } from "@/lib/pricing/volume-pricing";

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
  const [currency, setCurrency] = useState("USD");
  const [rows, setRows] = useState<Row[]>([]);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [removeIndex, setRemoveIndex] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/price-breaks`);
      if (res.status === 403) {
        const j = (await res.json().catch(() => ({}))) as { error?: string; requiredPlan?: string };
        if (j.error === "plan_upgrade_required") return setState({ kind: "locked", plan: j.requiredPlan ?? "standard" });
      }
      if (!res.ok) return setState({ kind: "error", message: "We couldn't load the pricing tiers." });
      const j = (await res.json()) as { basePrice: number; currency?: string; priceBreaks: { minQty: number; price: number }[] };
      setBase(j.basePrice);
      if (j.currency) setCurrency(j.currency);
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

  // Unsaved-changes guard (tab close/reload AND in-app links) is rendered below via <UnsavedChangesGuard>.

  const update = (i: number, patch: Partial<Row>) => {
    setSaved(false);
    setDirty(true);
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  };
  const add = () => {
    setSaved(false);
    setDirty(true);
    const last = rows[rows.length - 1];
    setRows([...rows, { minQty: String(last ? (Number(last.minQty) || 1) * 2 : 10), mode: "percent", value: "" }]);
  };
  const remove = (i: number) => {
    setRemoveIndex(null);
    setSaved(false);
    setDirty(true);
    setRows((rs) => rs.filter((_, idx) => idx !== i));
    setErrors([]);
    // The removed row had the focus: send it somewhere stable.
    setTimeout(() => document.getElementById("pb-add")?.focus(), 0);
  };

  async function save() {
    if (saving) return;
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
      toast.error("Volume pricing was not saved. Enter a valid value for the highlighted tiers.");
      document.getElementById(`pb-v-${local[0].index}`)?.focus();
      return;
    }
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/price-breaks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priceBreaks: payload }),
      });
      if (res.ok) {
        setSaved(true);
        setDirty(false);
        toast.success("Volume pricing saved.");
      } else {
        const j = (await res.json().catch(() => ({}))) as { errors?: FieldError[]; message?: string };
        setErrors(j.errors ?? [{ index: 0, field: "tiers", message: j.message ?? "Couldn't save the tiers." }]);
        toast.error("Volume pricing was not saved. Check the highlighted tiers.");
        const firstIdx = (j.errors ?? [])[0]?.index;
        const firstField = (j.errors ?? [])[0]?.field === "minQty" ? "q" : "v";
        if (typeof firstIdx === "number") document.getElementById(`pb-${firstField}-${firstIdx}`)?.focus();
      }
    } catch {
      setErrors([{ index: 0, field: "tiers", message: "Network error. Nothing was saved, so try again." }]);
      toast.error("Network error. Volume pricing was not saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="pricing-tiers-h" className="mt-8 rounded-xl border border-border/80 bg-card p-5 text-card-foreground shadow-xs sm:p-6">
      <UnsavedChangesGuard dirty={dirty} description="You have unsaved volume pricing changes. Leave this page and discard them?" />
      <h2 id="pricing-tiers-h" className="font-heading text-base font-semibold tracking-tight">
        Volume pricing
      </h2>
      <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted-foreground">
        Lower the per-unit price as the quantity in a customer&apos;s cart grows. Applied automatically at checkout.
      </p>
      {state.kind === "loading" && (
        <div className="mt-4 space-y-2" aria-busy="true" role="status">
          <span className="sr-only">Loading pricing tiers</span>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      )}
      {state.kind === "locked" && (
        <div role="status" className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground">{VOLUME_PRICING_PLAN_COPY} Upgrade to set price tiers.</p>
          <Button render={<Link href="/dashboard/billing" />} nativeButton={false} variant="outline" className="min-h-11">
            View plans
          </Button>
        </div>
      )}
      {state.kind === "error" && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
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
          <p className="mb-3 text-sm text-muted-foreground">
            Base price: <span className="font-medium text-foreground tabular-nums">{formatMoney(base, currency)}</span> per unit. Tiers apply when a cart holds at least the minimum quantity.
          </p>
          {rows.length === 0 && <p className="text-sm text-muted-foreground">No tiers yet. Use Add tier to start.</p>}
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
                      aria-invalid={rowErrors.some((e) => e.field === "minQty") || undefined}
                      aria-describedby={rowErrors.length ? `pb-err-${i}` : undefined}
                    />
                    <div role="group" aria-label={`Tier ${i + 1} pricing mode`} className="flex overflow-hidden rounded-md border border-border">
                      {(["percent", "absolute"] as Mode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={r.mode === m}
                          onClick={() => update(i, { mode: m, value: "" })}
                          className={`min-h-11 min-w-11 px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${r.mode === m ? "bg-primary text-primary-foreground" : "bg-card text-foreground"}`}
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
                      aria-invalid={rowErrors.some((e) => e.field === "price") || undefined}
                      aria-describedby={rowErrors.length ? `pb-err-${i}` : undefined}
                    />
                    <p className="text-sm text-muted-foreground sm:flex-1" aria-live="polite">
                      {price !== null
                        ? `${r.minQty || "?"}+ units: ${formatMoney(price, currency)} each${savingsPercent(base, price) > 0 ? ` (Save ${savingsPercent(base, price)}%)` : ""}`
                        : r.mode === "percent" ? "Enter a percent between 0 and 100" : "Enter a unit price"}
                    </p>
                    <Button type="button" variant="ghost" className="min-h-11 min-w-11" aria-label={`Remove tier ${i + 1}`} onClick={() => setRemoveIndex(i)}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  {rowErrors.length > 0 && (
                    <div id={`pb-err-${i}`}>
                      {rowErrors.map((e, k) => (
                        <p key={k} role="alert" className="text-sm text-destructive">
                          {e.message}
                        </p>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button id="pb-add" type="button" variant="outline" className="min-h-11" onClick={add} disabled={rows.length >= MAX_PRICE_BREAKS_PER_PRODUCT || saving}>
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              Add tier
            </Button>
            <Button type="button" className="min-h-11" onClick={() => void save()} disabled={saving} aria-busy={saving}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                "Save tiers"
              )}
            </Button>
            {rows.length >= MAX_PRICE_BREAKS_PER_PRODUCT && <p className="text-sm text-muted-foreground">You have reached the limit of {MAX_PRICE_BREAKS_PER_PRODUCT} tiers.</p>}
            {saved && (
              <p role="status" className="text-sm text-muted-foreground">
                Saved.
              </p>
            )}
            {dirty && !saved && !saving && <p role="status" className="text-sm text-muted-foreground">Unsaved changes.</p>}
          </div>
          {errors.some((e) => e.field === "tiers") && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {errors.find((e) => e.field === "tiers")?.message}
            </p>
          )}
        </div>
      )}
      <AlertDialog open={removeIndex !== null} onOpenChange={(open) => !open && setRemoveIndex(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove tier {removeIndex !== null ? removeIndex + 1 : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              Customers will stop getting this volume price once you save. You can add the tier again before saving to undo this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="min-h-11" onClick={() => removeIndex !== null && remove(removeIndex)}>
              Remove tier
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
