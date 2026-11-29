import { getTenantAnnouncements } from "@/lib/platform-settings/announcements";
import { statusPageHref } from "@/lib/status-page";
import { DashboardBannerSlot, type SlotAnnouncement, type SlotStripe } from "./DashboardBannerSlot";

// Streams in behind a Suspense boundary: the announcement lookup is six database round trips on its own, and the shell (sidebar,
// topbar, page) should not wait for it. A failure must not break the shell, so it falls back to no announcements.
// stripe / demoHref are server-known, so the Suspense fallback (DashboardBannerSlot with no announcements) already shows them: only announcements stream in.
export async function DashboardBanners({ legalNotice = null, tenantId, userId, plan, canDismiss, stripe = null, demoHref = null }: { legalNotice?: SlotAnnouncement | null; tenantId: string; userId: string; plan: string | null; canDismiss: boolean; stripe?: SlotStripe | null; demoHref?: string | null }) {
  const announcements = await getTenantAnnouncements(tenantId, userId, (plan as never) ?? null).catch(() => []);
  return <DashboardBannerSlot announcements={legalNotice ? [legalNotice, ...announcements] : announcements} canDismiss={canDismiss} statusUrl={statusPageHref()} stripe={stripe} demoHref={demoHref} />;
}
