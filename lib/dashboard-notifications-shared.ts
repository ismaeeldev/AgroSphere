// Client-safe notification types and pure helpers (no server imports): shared by the topbar menu, the server loader
// (lib/dashboard-notifications.ts) and the read API route.
export const NOTIFICATION_KEYS = ["pending", "lowStock", "disputes", "tickets", "reviews", "messages", "payments", "aiCap", "aiPaused"] as const;
export type NotificationKey = (typeof NOTIFICATION_KEYS)[number];

export interface NotificationItem {
  key: NotificationKey;
  label: string;
  /** Number shown next to the label (for aiCap this is the percent of the daily cap used). */
  count: number;
  href: string;
  /** Opaque state marker: marking read stores it, so a changed state is unread again. */
  fingerprint: string;
  unread: boolean;
}

export const NOTIFICATION_COPY: Record<NotificationKey, { label: string; href: string }> = {
  pending: { label: "Open orders", href: "/dashboard/orders" },
  lowStock: { label: "Low-stock products", href: "/dashboard/products?stock=low_stock" },
  disputes: { label: "Open disputes", href: "/dashboard/finance" },
  tickets: { label: "Open support tickets", href: "/dashboard/support" },
  reviews: { label: "Flagged reviews to moderate", href: "/dashboard/reviews" },
  messages: { label: "Unanswered customer messages", href: "/dashboard/support-inbox" },
  payments: { label: "Connect payments", href: "/dashboard/billing" },
  aiCap: { label: "AI daily cap used", href: "/dashboard/ai/settings" },
  // F-3008: the in-app counterpart of the warning e-mail (limit reached, key rejected, out of credit): the assistant is paused for customers.
  aiPaused: { label: "AI assistant paused (limit or key)", href: "/dashboard/ai/settings" },
};

/** Fingerprint of a notification state. Counts are bucketed only for the AI cap so every 1% does not re-notify. */
export function fingerprintFor(key: NotificationKey, count: number): string {
  if (key === "aiCap") return String(Math.floor(count / 10) * 10);
  return String(count);
}

/** Unread = something to look at AND the user has not seen this exact state. */
export function isUnread(count: number, seenFingerprint: string | undefined, fingerprint: string): boolean {
  return count > 0 && seenFingerprint !== fingerprint;
}

export function buildItems(counts: Partial<Record<NotificationKey, number>>, reads: ReadonlyMap<string, string>): NotificationItem[] {
  const out: NotificationItem[] = [];
  for (const key of NOTIFICATION_KEYS) {
    const count = counts[key];
    if (count === undefined) continue;
    const fingerprint = fingerprintFor(key, count);
    out.push({ key, ...NOTIFICATION_COPY[key], count, fingerprint, unread: isUnread(count, reads.get(key), fingerprint) });
  }
  return out;
}

/** aiCap only notifies from 80% of the cap. */
export const AI_CAP_WARN_PERCENT = 80;
