"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Scale, X } from "lucide-react";
import type { CatalogProduct } from "@/lib/storefront/catalog";
import { compareSnapshotAction } from "@/app/(storefront)/products/actions";

// SF1 gap: compare up to 3 products. Per-viewer convenience kept in localStorage (guarded), shared between cards,
// the tray and other tabs through one tiny external store.

const KEY = "sf.compare.v1";
export const COMPARE_MAX = 3;
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export type CompareItem = { id: string; name: string; priceLabel: string; category: string; stock: number; restricted: boolean; rating: string | null };

const listeners = new Set<() => void>();
let cache: { raw: string; items: CompareItem[] } = { raw: "[]", items: [] };

function read(): CompareItem[] {
  let raw = "[]";
  try {
    raw = window.localStorage.getItem(KEY) ?? "[]";
  } catch {
    return cache.items;
  }
  if (raw === cache.raw) return cache.items;
  try {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed)
      ? parsed.filter((r): r is CompareItem => typeof r?.id === "string" && typeof r?.name === "string").slice(0, COMPARE_MAX)
      : [];
    cache = { raw, items };
  } catch {
    cache = { raw: "[]", items: [] };
  }
  return cache.items;
}

function write(items: CompareItem[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    cache = { raw: JSON.stringify(items), items };
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

const EMPTY: CompareItem[] = [];
function useCompare(): CompareItem[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

function toItem(p: CatalogProduct): CompareItem {
  return { id: p.id, name: p.name, priceLabel: p.priceLabel, category: p.categoryName, stock: p.stock, restricted: p.regulatoryClass === "restricted_use", rating: p.rating };
}

export function CompareToggle({ product, compact = false }: { product: CatalogProduct; compact?: boolean }) {
  const items = useCompare();
  const on = items.some((i) => i.id === product.id);
  const full = !on && items.length >= COMPARE_MAX;
  if (compact) {
    return (
      <button
        type="button"
        aria-pressed={on}
        disabled={full}
        aria-label={on ? `Remove ${product.name} from compare` : `Compare ${product.name}`}
        title={full ? `You can compare up to ${COMPARE_MAX} products` : on ? "Remove from compare" : "Compare"}
        onClick={() => write(on ? items.filter((i) => i.id !== product.id) : [...items, toItem(product)])}
        className={`relative z-20 inline-flex h-11 w-11 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-colors disabled:opacity-50 ${FOCUS_RING} ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/90 text-muted-foreground hover:text-primary-ink"}`}
      >
        <Scale className="size-4" aria-hidden="true" />
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={full}
      title={full ? `You can compare up to ${COMPARE_MAX} products` : undefined}
      onClick={() => write(on ? items.filter((i) => i.id !== product.id) : [...items, toItem(product)])}
      className={`-mt-2 mb-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${FOCUS_RING} ${on ? "border-primary/30 bg-primary/10 text-primary-ink" :"border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-primary-ink"}`}
    >
      <Scale className="size-3.5" aria-hidden="true" />
      {on ? "Added to compare" : "Compare"}
      <span className="sr-only"> {product.name}</span>
    </button>
  );
}

export function CompareTray() {
  const items = useCompare();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const shown = open && items.length > 0;
  // The saved copy can be days old: while the dialog is open, show what the store has NOW (null = no longer sold).
  const [fresh, setFresh] = useState<Record<string, CompareItem | null> | null>(null);
  const idsKey = items.map((i) => i.id).join(",");
  useEffect(() => {
    if (!shown) return;
    let alive = true;
    compareSnapshotAction(idsKey.split(",")).then((rows) => {
      if (!alive) return;
      const byId = new Map(rows.map((p) => [p.id, toItem(p)]));
      setFresh(Object.fromEntries(idsKey.split(",").map((id) => [id, byId.get(id) ?? null])));
    }).catch(() => { if (alive) setFresh(null); });
    return () => { alive = false; };
  }, [shown, idsKey]);
  const view = items.map((i) => (fresh && i.id in fresh ? fresh[i.id] : i));
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (shown && !d.open) d.showModal();
    if (!shown && d.open) d.close();
  }, [shown]);
  if (items.length === 0) return null;
  const rows: { label: string; get: (i: CompareItem) => string }[] = [
    { label: "Price", get: (i) => i.priceLabel },
    { label: "Category", get: (i) => i.category },
    { label: "Rating", get: (i) => i.rating ?? "No rating yet" },
    { label: "Availability", get: (i) => (i.stock > 0 ? "In stock" : "Out of stock") },
    { label: "Regulatory", get: (i) => (i.restricted ? "Restricted use" : "General use") },
  ];
  return (
    <>
      <div className="fixed inset-x-4 bottom-[5.25rem] z-40 mx-auto flex max-w-xl items-center justify-between gap-3 rounded-full border border-border bg-card/95 px-4 py-2 shadow-xl backdrop-blur md:bottom-6">
        <p className="truncate text-sm font-medium text-foreground">
          {items.length}/{COMPARE_MAX} to compare
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => write([])} className={`min-h-11 rounded-full px-3 text-sm text-muted-foreground hover:text-foreground ${FOCUS_RING}`}>
            Clear
          </button>
          <button
            type="button"
            disabled={items.length < 2}
            onClick={() => setOpen(true)}
            className={`min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50 ${FOCUS_RING}`}
          >
            {items.length < 2 ? "Pick one more" : "Compare"}
          </button>
        </div>
      </div>
      <dialog ref={ref} onClose={() => setOpen(false)} aria-labelledby="compare-title" className="m-auto w-[min(56rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card p-0 text-foreground backdrop:bg-black/50">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h2 id="compare-title" className="text-lg font-bold">Compare products</h2>
          <button type="button" aria-label="Close comparison" onClick={() => setOpen(false)} className={`flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-muted ${FOCUS_RING}`}>
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-x-auto p-3 sm:p-5">
          <table className="w-full table-fixed text-left text-xs sm:text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-[4.25rem] pb-3 font-medium text-muted-foreground sm:w-28"><span className="sr-only">Attribute</span></th>
                {items.map((i, n) => view[n] === null ? (
                  <th key={i.id} scope="col" className="break-words pb-3 pr-2 align-top sm:pr-3"><span className="font-semibold text-foreground">{i.name}</span><span className="block text-xs font-normal text-muted-foreground">No longer available</span></th>
                ) : (
                  <th key={i.id} scope="col" className="break-words pb-3 pr-2 align-top sm:pr-3">
                    <Link href={`/products/${i.id}`} className={`font-semibold text-primary-ink underline-offset-4 hover:underline ${FOCUS_RING}`}>{i.name}</Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-border">
                  <th scope="row" className="py-3 pr-2 text-left font-medium text-muted-foreground sm:pr-3">{r.label}</th>
                  {items.map((i, n) => (
                    <td key={i.id} className="break-words py-3 pr-2 text-foreground sm:pr-3">{view[n] ? r.get(view[n] as CompareItem) : "-"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </dialog>
    </>
  );
}
