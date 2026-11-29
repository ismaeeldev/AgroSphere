"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { Info, OctagonAlert, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePathname } from "next/navigation";
import { DEMO_DASHBOARD_NOTICE } from "@/lib/demo/constants";
import { LOW_STOCK_HREF, lowStockBannerText, useLowStockState } from "./LowStockBanner";
import { useDemoBannerHidden } from "./DemoDisclosureBanner";
import { stripeBannerCopy } from "@/components/dashboard/billing/StripeOnboardingBanner";
import { BannerStrip, type StripMessage } from "./BannerStrip";

// Module 13.3 - THE single banner slot of the Dashboard layout. Banner sources (platform announcements, Module 12.2's low-stock alert) all
// render through here, stacked most-severe first, so there is never a second competing banner region. Announcements arrive server-rendered
// as props (present in the first HTML: no layout shift); the low-stock source fetches client-side and slots in at its own priority.
export type BannerSeverity = "info" | "warning" | "critical";
export interface SlotAnnouncement { id: string; title: string; body: string; severity: BannerSeverity; dismissible: boolean }
const RANK: Record<BannerSeverity, number> = { info: 1, warning: 2, critical: 3 };
const STYLE: Record<BannerSeverity, string> = {
  info: "bg-muted",
  warning: "border-warning/30 bg-warning/10",
  critical: "border-destructive/30 bg-destructive/10",
};
const ICON = { info: Info, warning: TriangleAlert, critical: OctagonAlert } as const;

export interface BannerItem { key: string; severity: BannerSeverity; node: React.ReactNode }

/** Pure ordering: severity desc, then source order (stable). Exported for tests. */
export function orderBanners(items: BannerItem[]): BannerItem[] {
  return items.map((b, i) => ({ b, i })).sort((x, y) => RANK[y.b.severity] - RANK[x.b.severity] || x.i - y.i).map((x) => x.b);
}

export function AnnouncementBannerView({ a, onDismiss, statusUrl }: { a: SlotAnnouncement; onDismiss?: () => void; statusUrl?: string }) {
  const Icon = ICON[a.severity];
  return (
    <div role={a.severity === "critical" ? "alert" : "status"} aria-live={a.severity === "critical" ? "assertive" : "polite"} data-banner-severity={a.severity} className={cn("flex items-start gap-3 border-b px-4 py-1.5 text-[13px] text-foreground lg:px-8", STYLE[a.severity])}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 break-words">
        <span className="font-semibold">{a.title}</span> <span>{a.body}</span>
        {a.severity !== "info" && statusUrl && (
          <> <a href={statusUrl} className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring md:min-h-0" target="_blank" rel="noopener noreferrer">Status page<span className="sr-only"> (opens in a new tab)</span></a></>
        )}
      </p>
      {a.dismissible && onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={`Dismiss announcement: ${a.title}`} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none md:h-8 md:w-8">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function BannerStack({ items }: { items: BannerItem[] }) {
  const ordered = orderBanners(items);
  if (ordered.length === 0) return null;
  return (
    <div data-testid="dashboard-banner-slot" role="region" aria-label="Notices">
      {ordered.map((b) => <div key={b.key}>{b.node}</div>)}
    </div>
  );
}

export interface SlotStripe { hasAccount: boolean; detailsSubmitted: boolean }

/** Pure: every message the dashboard can show, as strip messages (the strip orders them by priority). Exported for tests. */
export function buildStripMessages(input: {
  announcements: SlotAnnouncement[];
  statusUrl?: string;
  stripe?: SlotStripe | null;
  demoHref?: string | null;
  lowStock?: { count: number; onDismiss: () => void } | null;
  onDismissAnnouncement?: (id: string) => void;
  onDismissDemo?: () => void;
  demoHidden?: boolean;
  hidePayments?: boolean;
}): StripMessage[] {
  const out: StripMessage[] = [];
  if (input.stripe && !input.hidePayments) {
    const c = stripeBannerCopy(input.stripe.hasAccount, input.stripe.detailsSubmitted);
    out.push({ key: "payments", kind: "payments", severity: "warning", text: c.text, action: { label: c.actionLabel, href: c.href } });
  }
  for (const a of input.announcements) {
    out.push({
      key: `a:${a.id}`,
      kind: "announcement",
      severity: a.severity,
      title: a.title,
      text: a.body,
      action: a.severity !== "info" && input.statusUrl ? { label: "Status page", href: input.statusUrl, external: true } : undefined,
      onDismiss: a.dismissible && input.onDismissAnnouncement ? () => input.onDismissAnnouncement!(a.id) : undefined,
      dismissLabel: `Dismiss announcement: ${a.title}`,
    });
  }
  if (input.lowStock) out.push({ key: "low-stock", kind: "low-stock", severity: "warning", text: lowStockBannerText(input.lowStock.count), action: { label: "Review low stock", href: LOW_STOCK_HREF }, onDismiss: input.lowStock.onDismiss, dismissLabel: "Dismiss low stock alert" });
  if (input.demoHref && !input.demoHidden) out.push({ key: "demo", kind: "demo", severity: "info", text: DEMO_DASHBOARD_NOTICE, action: { label: "Explore the real thing", href: input.demoHref, external: true }, onDismiss: input.onDismissDemo, dismissLabel: "Dismiss demo notice for this session" });
  return out;
}

export function DashboardBannerSlot({ announcements, canDismiss = true, statusUrl, stripe = null, demoHref = null }: { announcements: SlotAnnouncement[]; canDismiss?: boolean; statusUrl?: string; stripe?: SlotStripe | null; demoHref?: string | null }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  const lowStock = useLowStockState();
  const [demoHidden, dismissDemo] = useDemoBannerHidden();
  const onBilling = usePathname() === "/dashboard/billing";

  async function dismiss(id: string) {
    setGone((g) => new Set(g).add(id));
    try {
      const res = await fetch(`/api/dashboard/announcements/${id}/dismiss`, { method: "POST" });
      if (!res.ok) throw new Error("dismiss_failed");
    } catch {
      // Roll back the optimistic hide so the notice is not silently lost, and tell the user why it is back.
      setGone((g) => { const n = new Set(g); n.delete(id); return n; });
      toast.error("Could not dismiss the announcement. Try again.");
    }
  }
  const visible = announcements.filter((a) => a.severity === "critical" || !gone.has(a.id));
  const messages = buildStripMessages({
    announcements: visible, statusUrl, stripe, demoHref, lowStock, demoHidden, hidePayments: onBilling,
    onDismissAnnouncement: canDismiss ? (id) => void dismiss(id) : undefined,
    onDismissDemo: dismissDemo,
  });
  if (messages.length === 0) return null;
  return <BannerStrip messages={messages} />;
}
