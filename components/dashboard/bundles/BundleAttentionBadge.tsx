"use client";

import { useEffect, useState } from "react";

// Module 12.3 - sidebar "needs attention" badge for the Bundles nav item. Source: GET
// /api/dashboard/bundles/attention ({ count }). The nav only renders the Bundles item for plans
// and roles that may see it, so a 401/403 simply renders nothing. The badge is absolutely
// positioned over the icon's corner, so it never changes the nav row's size (no layout shift).
export const BUNDLE_ATTENTION_ENDPOINT = "/api/dashboard/bundles/attention";
const POLL_MS = 120_000;

export function bundleAttentionLabel(label: string, count: number): string {
  return count > 0 ? `${label}, ${count} ${count === 1 ? "bundle needs" : "bundles need"} attention` : label;
}

export function BundleAttentionBadgeView({ count }: { count: number }) {
  if (!(count > 0)) return null; // also hides NaN/undefined
  return (
    <span
      data-testid="bundle-attention-badge"
      aria-hidden="true"
      className="pointer-events-none absolute -right-2 -top-2 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[10px] font-bold leading-none text-warning-foreground"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** Count of bundles flagged needsAttention (0 while loading, on error, or when not permitted). */
export function useBundleAttentionCount(enabled: boolean, refreshKey?: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    async function load() {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch(BUNDLE_ATTENTION_ENDPOINT, { cache: "no-store" });
        if (!res.ok) return;
        const body = await res.json();
        if (!cancelled && typeof body?.count === "number" && body.count >= 0) setCount(Math.floor(body.count));
      } catch {
        /* network blip: keep the last known count */
      }
    }
    void load();
    const t = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [enabled, refreshKey]);
  return enabled ? count : 0;
}
