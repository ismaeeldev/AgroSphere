"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Package, Plus, Search, X } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { RevealGroup, RevealItem } from "@/components/dashboard/products/catalog-ui";
import { CurrencyInput } from "@/components/dashboard/ui/CurrencyInput";
import { Stepper } from "@/components/dashboard/ui/Stepper";
import { formatMoney, fromMinor, toMinor } from "@/lib/orders/money";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { BundleEditorSkeleton } from "./BundleEditorSkeleton";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { FieldError, FormSectionCard, StickySaveBar } from "@/components/dashboard/forms/FormCards";
import { bundleSavings, BUNDLE_MAX_CONSTITUENTS, BUNDLE_MAX_UNITS_PER_CONSTITUENT } from "@/lib/bundles/shared";

const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
type Line = { productId: string; name: string; price: number; quantity: number };
type Opt = { id: string; name: string; price: number; stock: number };
export type BundleFieldErrors = { name?: string; items?: string; price?: string };

/** Client-side mirror of the server rules (the server stays authoritative). Pure, so it is unit-testable. */
export function validateBundleDraft(d: { name: string; price: string; lines: { quantity: number }[] }): BundleFieldErrors {
  const e: BundleFieldErrors = {};
  if (!d.name.trim()) e.name = "Give the bundle a name.";
  if (d.lines.length < 2) e.items = "A bundle needs at least 2 different products.";
  const pn = Number(d.price);
  if (!/^(\d+\.?\d*|\.\d+)$/.test(d.price.trim()) || !Number.isFinite(pn) || pn <= 0) e.price = "Bundle price must be greater than zero.";
  else if (Math.abs(pn * 100 - Math.round(pn * 100)) > 1e-6) e.price = "Bundle price can have at most 2 decimal places.";
  return e;
}

export function BundleEditorView(p: {
  lines: Line[]; price: string; name: string; error: string | null; saving: boolean; savingsText: string;
  opts: Opt[] | null; optsLoading: boolean; optsError?: boolean; q: string; isActive: boolean; loading?: boolean; fieldErrors?: BundleFieldErrors; dirty?: boolean; currency?: string; notice?: string | null;
  onQ: (v: string) => void; onAdd: (o: Opt) => void; onQty: (id: string, n: number) => void; onRemove: (id: string) => void;
  onPrice: (v: string) => void; onName: (v: string) => void; onActive: (v: boolean) => void; onSubmit: () => void;
}) {
  // Integer minor-unit total (a float sum of price x quantity drifts: 19.99 x 3 = 59.97000000000001).
  const individual = bundleSavings(p.lines, 0).individualTotal;
  const needMore = p.lines.length < 2;
  const fe = p.fieldErrors ?? {};
  const cur = p.currency ?? "USD";
  const priceNum = Number(p.price);
  const priceMinor = p.price.trim() !== "" && Number.isFinite(priceNum) ? toMinor(priceNum, cur) : null;
  return (
    <form className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]" onSubmit={(e) => { e.preventDefault(); p.onSubmit(); }} noValidate>
      <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-1">
        {p.notice && <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">{p.notice}</p>}
        {p.error && <p id="bundle-error" tabIndex={-1} role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive outline-none">{p.error}</p>}

        <FormSectionCard id="bundle-details" title="Details" description="How this kit appears on your storefront.">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="b-name" className="text-sm font-medium">Bundle name</label>
            <Input id="b-name" value={p.name} onChange={(e) => p.onName(e.target.value)} maxLength={120} placeholder="e.g. Starter crop-care kit" aria-invalid={fe.name ? true : undefined} aria-describedby={fe.name ? "b-name-err" : undefined} />
            <FieldError id="b-name-err" message={fe.name} />
            <p className="text-xs text-muted-foreground">{p.name.length}/120</p>
          </div>
        </FormSectionCard>

        <FormSectionCard id="bundle-products" title={"Products (min 2, max " + BUNDLE_MAX_CONSTITUENTS + ")"}>
          <fieldset className="flex flex-col gap-3" aria-describedby={fe.items ? "b-items-err" : undefined}>
            <legend className="sr-only">Products in this bundle</legend>
            <p className="text-sm text-muted-foreground">{p.lines.length} of {BUNDLE_MAX_CONSTITUENTS} selected{needMore ? `, add ${2 - p.lines.length} more to continue` : ""}.</p>
            <FieldError id="b-items-err" message={fe.items} />
            {p.lines.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No products added yet. Search below and pick products for this kit.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {p.lines.map((l) => (
                  <li key={l.productId} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/80 bg-background/60 p-3 shadow-2xs">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-ink"><Package className="size-4" aria-hidden /></span>
                    <span className="min-w-0 flex-1 basis-40">
                      <span className="block truncate text-sm font-medium text-foreground">{l.name}</span>
                      <span className="block font-mono text-xs tabular-nums text-muted-foreground">{formatMoney(l.price, cur)} each</span>
                    </span>
                    <label className="sr-only" htmlFor={`q-${l.productId}`}>Quantity of {l.name}</label>
                    <Stepper id={`q-${l.productId}`} label={`quantity of ${l.name}`} value={l.quantity} min={1} max={BUNDLE_MAX_UNITS_PER_CONSTITUENT} onValueChange={(n) => p.onQty(l.productId, n)} />
                    <Button type="button" variant="ghost" className={`size-9 rounded-lg p-0 text-muted-foreground hover:text-destructive ${FOCUS}`} onClick={() => p.onRemove(l.productId)} aria-label={`Remove ${l.name}`}><X className="size-4" aria-hidden /></Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="b-search" className="text-xs text-muted-foreground">Search active products to add</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input id="b-search" type="search" value={p.q} onChange={(e) => p.onQ(e.target.value)} className="pl-9" placeholder="Search products…" />
              </div>
            </div>
            <ul className="flex max-h-[14.75rem] flex-col gap-1 overflow-auto overscroll-contain rounded-lg" aria-label="Matching products" aria-busy={p.optsLoading}>
              {p.optsLoading && <li><Skeleton className="h-11 w-full" /></li>}
              {!p.optsLoading && p.optsError && <li role="alert" className="text-sm text-destructive">We could not search products. Check your connection and try again.</li>}
              {!p.optsLoading && !p.optsError && p.opts?.length === 0 && <li className="text-sm text-muted-foreground">No active products found.</li>}
              {p.opts?.filter((o) => !p.lines.some((l) => l.productId === o.id)).map((o) => (
                <li key={o.id}>
                  <button type="button" disabled={p.lines.length >= BUNDLE_MAX_CONSTITUENTS} className={`flex min-h-11 w-full items-center justify-between gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-0.5 rounded-xl border border-border/70 bg-card px-3.5 py-2 text-left text-sm transition-colors motion-reduce:transition-none hover:bg-muted/50 disabled:opacity-50 ${FOCUS}`} onClick={() => p.onAdd(o)}>
                    <span className="flex min-w-0 items-center gap-2"><Plus className="size-4 shrink-0 text-primary-ink" aria-hidden /><span className="truncate font-medium text-foreground">{o.name}</span></span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{formatMoney(o.price, cur)} · {o.stock > 0 ? `${o.stock.toLocaleString("en-US")} in stock` : "Out of stock"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </fieldset>
        </FormSectionCard>
      </div>

      <FormSectionCard id="bundle-pricing" title="Pricing & visibility" className="lg:col-start-2 lg:row-start-1 lg:sticky lg:top-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="b-price" className="text-sm font-medium">Bundle price</label>
          <CurrencyInput id="b-price" currency={cur} value={priceMinor} onValueChange={(m, ok) => p.onPrice(!ok ? "?" : m === null ? "" : String(fromMinor(m, cur)))} aria-describedby={fe.price ? "b-savings b-price-err" : "b-savings"} aria-invalid={fe.price ? true : undefined} />
          <FieldError id="b-price-err" message={fe.price} />
          <p id="b-savings" aria-live="polite" className="text-sm text-muted-foreground">{p.savingsText}</p>
        </div>
        {p.lines.length > 0 && (
          <dl className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/30 px-3.5 py-2.5 text-sm">
            <dt className="text-muted-foreground">Individual total</dt>
            <dd className="font-mono font-medium tabular-nums text-foreground">{formatMoney(individual, cur)}</dd>
          </dl>
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border/80 p-3.5 text-sm transition-colors motion-reduce:transition-none hover:bg-muted/20">
          <input type="checkbox" checked={p.isActive} onChange={(e) => p.onActive(e.target.checked)} className={`size-5 accent-primary ${FOCUS}`} />
          <span><span className="block font-medium text-foreground">Active on storefront</span><span className="block text-xs text-muted-foreground">Inactive bundles stay hidden from farmers.</span></span>
        </label>
      </FormSectionCard>
      {/* Last in the DOM so on phones it comes after Pricing; on desktop it sits under the left column. */}
      <StickySaveBar className="lg:col-start-1 lg:row-start-2" dirty={p.dirty ?? true} saving={p.saving} disabled={p.loading} saveLabel="Save bundle" error={null} />
    </form>
  );
}

export function BundleEditorClient({ bundleId }: { bundleId?: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [isActive, setActive] = useState(true);
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<Opt[] | null>(null);
  const [optsLoading, setOL] = useState(true);
  const [optsError, setOptsError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<BundleFieldErrors>({});
  const [dirty, setDirty] = useState(false);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { setDirty(true); setFieldErrors({}); set(v); };
  const [loadingBundle, setLoadingBundle] = useState(Boolean(bundleId));
  const [currency, setCurrency] = useState("USD");
  const [notice, setNotice] = useState<string | null>(null);
  const [loadFailure, setLoadFailure] = useState<null | "notfound" | "error">(null);
  useEffect(() => {
    if (!bundleId) return;
    fetch("/api/dashboard/bundles").then(async (r) => {
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) return setLoadFailure("error");
      if (typeof d.currency === "string") setCurrency(d.currency);
      const b = d.bundles?.find((x: { id: string }) => x.id === bundleId);
      if (!b) return setLoadFailure("notfound");
      setName(b.name); setPrice(String(b.price)); setActive(b.isActive); setDirty(false);
      const gone = b.constituents.filter((c: { archived: boolean }) => c.archived) as { name: string }[];
      if (gone.length > 0) setNotice(`${gone.map((c) => c.name).join(", ")} ${gone.length === 1 ? "is" : "are"} no longer available and was left out of this list. Add a replacement before you save.`);
      setLines(b.constituents.filter((c: { archived: boolean }) => !c.archived).map((c: Line) => ({ productId: c.productId, name: c.name, price: c.price, quantity: c.quantity })));
    }).catch(() => setLoadFailure("error")).finally(() => setLoadingBundle(false));
  }, [bundleId]);
  useEffect(() => {
    if (loadFailure) return;
    const t = setTimeout(() => {
      setOL(true);
      setOptsError(false);
      fetch(`/api/dashboard/bundles/products?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("search_failed")))).then((d) => setOpts(d.products ?? [])).catch(() => { setOptsError(true); setOpts([]); }).finally(() => setOL(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q, loadFailure]);
  const pn = Number(price);
  const sav = bundleSavings(lines, Number.isFinite(pn) ? pn : 0);
  const savingsText = lines.length && pn > 0
    ? `Individual total: ${formatMoney(sav.individualTotal, currency)} — Bundle price: ${formatMoney(pn, currency)} — ${sav.exceedsTotal ? "Price is above the individual total" : `Savings: ${sav.savingsPercent}%`}`
    : "Add products and a price to see your savings.";
  // A save error appears at the top of a long form: bring it into view and move focus to it.
  useEffect(() => {
    if (error) document.getElementById("bundle-error")?.focus();
  }, [error]);
  // Unsaved-changes guard (browser unload + in-app links) is rendered below via <UnsavedChangesGuard>.
  async function submit() {
    if (saving) return; // no double submit
    const fe = validateBundleDraft({ name, price, lines });
    if (Object.keys(fe).length > 0) {
      setFieldErrors(fe);
      setError("Fix the highlighted fields and try again.");
      toast.error("Could not save the bundle. Check the highlighted fields.");
      return;
    }
    setSaving(true); setError(null); setFieldErrors({});
    try {
      const body = { name, price: pn, isActive, items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })) };
      const res = await fetch(bundleId ? `/api/dashboard/bundles/${bundleId}` : "/api/dashboard/bundles", {
        method: bundleId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bundleId ? { action: "update", ...body } : body),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null); // parse the BODY, not the Response, or every server message is lost
        const msg = apiErrorMessage(parseApiError(errBody), "Could not save the bundle.");
        const field = (errBody as { field?: unknown } | null)?.field;
        if (field === "name" || field === "price" || field === "items") setFieldErrors({ [field]: msg });
        setError(msg);
        toast.error(msg);
        return;
      }
      setDirty(false);
      toast.success("Bundle saved.");
      router.push("/dashboard/bundles");
      router.refresh();
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      toast.error("Could not reach the server. The bundle was not saved.");
    } finally {
      setSaving(false);
    }
  }
  if (loadingBundle && !loadFailure) return <BundleEditorSkeleton label="Loading bundle" />;
  if (loadFailure) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <h1 className="text-xl font-semibold">{loadFailure === "notfound" ? "Bundle not found" : "We could not load this bundle"}</h1>
        <p className="text-sm text-muted-foreground">
          {loadFailure === "notfound" ? "It may have been deleted, or the link is wrong. Head back to your bundles to find it." : "Something went wrong while loading it. Check your connection and try again."}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {loadFailure === "error" && <Button type="button" className={`min-h-11 ${FOCUS}`} onClick={() => window.location.reload()}>Try again</Button>}
          <Button render={<Link href="/dashboard/bundles" />} nativeButton={false} variant={loadFailure === "error" ? "outline" : "default"} className={`min-h-11 ${FOCUS}`}>Back to bundles</Button>
        </div>
      </div>
    );
  }
  return (
    <RevealGroup className="flex min-w-0 flex-col gap-4">
      <UnsavedChangesGuard dirty={dirty} description="You have unsaved changes. Leave this page and discard them?" />
      <RevealItem><PageHeader className="pb-0" title={bundleId ? "Edit bundle" : "New bundle"} description="Group two or more products into a kit with its own price." breadcrumbs={[{ label: "Bundles", href: "/dashboard/bundles" }, { label: bundleId ? "Edit" : "New" }]} /></RevealItem>
      <RevealItem><BundleEditorView {...{ lines, price, name, error, saving, savingsText, opts, optsLoading, optsError, q, isActive, fieldErrors, currency, notice, dirty }} loading={loadingBundle}
        onQ={setQ} onAdd={touch((o: Opt) => setLines((l) => (l.some((x) => x.productId === o.id) ? l : [...l, { productId: o.id, name: o.name, price: o.price, quantity: 1 }])))}
        onQty={(id, n) => { setDirty(true); setLines((l) => l.map((x) => (x.productId === id ? { ...x, quantity: n } : x))); }}
        onRemove={touch((id: string) => setLines((l) => l.filter((x) => x.productId !== id)))} onPrice={touch(setPrice)} onName={touch(setName)} onActive={touch(setActive)} onSubmit={submit} /></RevealItem>
    </RevealGroup>
  );
}
