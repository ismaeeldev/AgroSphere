"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TriangleAlert, X } from "lucide-react";

// Module 12.2 (SRS 3.14.4) - global dismissible low-stock banner. Dismissal is per browser SESSION
// (sessionStorage) and remembers the newest crossing event id it hid, so a LATER crossing (a
// different event id) shows the banner again; it is never permanently suppressed.
// Module 13.3: rendered THROUGH the shared <DashboardBannerSlot> (components/dashboard/layout/DashboardBannerSlot.tsx) via useLowStockBanner().
export const LOW_STOCK_DISMISS_KEY = "agrosphere.lowStock.dismissedEvent";
export const LOW_STOCK_HREF = "/dashboard/products?stock=low_stock";
const POLL_MS = 60_000;

export function lowStockBannerText(count: number): string {
  return `${count} ${count === 1 ? "product is" : "products are"} running low on stock`;
}

export function LowStockBannerView({ count, onDismiss }: { count: number; onDismiss: () => void }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-[13px] text-foreground lg:px-8">
      <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <Link href={LOW_STOCK_HREF} className="inline-flex min-h-11 items-center rounded-sm font-medium underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-0">
          {lowStockBannerText(count)}
        </Link>
      </p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss low stock alert"
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:h-8 md:w-8"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Structured low-stock state (count + dismiss) for the banner slot / mobile strip. null = nothing to show. */
export function useLowStockState(): { count: number; onDismiss: () => void } | null {
  const [summary, setSummary] = useState<{ count: number; latestEventId: string | null } | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/dashboard/low-stock-alerts", { cache: "no-store" });
        if (!res.ok) return; // 403 for roles without product access: render nothing
        const body = await res.json();
        if (!cancelled && typeof body?.count === "number") {
          try {
            setDismissed(window.sessionStorage.getItem(LOW_STOCK_DISMISS_KEY));
          } catch {
            /* storage unavailable: dismissal stays in-memory */
          }
          setSummary({ count: body.count, latestEventId: body.latestEventId ?? null });
        }
      } catch {
        /* network blip: keep the last known state */
      }
    }
    void load();
    const t = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  if (!summary || summary.count === 0 || !summary.latestEventId || summary.latestEventId === dismissed) return null;
  const id = summary.latestEventId;
  return {
    count: summary.count,
    onDismiss: () => {
      setDismissed(id);
      try {
        window.sessionStorage.setItem(LOW_STOCK_DISMISS_KEY, id);
      } catch {
        /* ignore */
      }
    },
  };
}

export function useLowStockBanner(): React.ReactNode | null {
  const s = useLowStockState();
  return s ? <LowStockBannerView count={s.count} onDismiss={s.onDismiss} /> : null;
}

export function LowStockBanner() {
  return <>{useLowStockBanner()}</>;
}
