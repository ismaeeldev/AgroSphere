import type { Role } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { getOpenDisputeCount, getRevenueForWindow } from "@/lib/finance/queries";
import { getLowStockCount } from "@/lib/orders/low-stock-crossing";
import { localYmd, zonedMidnightUtc } from "@/lib/tz";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { buildOrderListWhere } from "@/lib/orders/list-filters";

// Module 12.6 - Dashboard Home COMPOSITION layer. Every number here comes from a SOURCE module's
// query (re-exported or called, never re-derived):
//   revenue   -> lib/finance/queries getRevenueForWindow (6.6 revenuePredicate + refund netting)
//   low stock -> lib/orders/low-stock-crossing getLowStockCount (12.2 open crossing events = banner)
//   disputes  -> lib/finance/queries getOpenDisputeCount (8.5 fields, same filter as the dispute log)
//   pending   -> lib/orders/list-filters buildOrderListWhere default "active" view (the Orders list)
//   AI usage  -> lib/ai/cost-budget getAiCostUsageForTenant (11.4 Redis counter, read-only)
// Widget access mirrors each destination page's own role set (finance widgets: finance roles only).

export const FINANCE_WIDGET_ROLES: Role[] = ["finance_manager", "tenant_owner", "tenant_admin"];
export const ORDER_WIDGET_ROLES: Role[] = ["order_manager", "tenant_owner", "tenant_admin"];
export const PRODUCT_WIDGET_ROLES: Role[] = ["product_manager", "tenant_owner", "tenant_admin"];
export const OWNER_WIDGET_ROLES: Role[] = ["tenant_owner", "tenant_admin"];

export function hasAnyRole(userRoles: readonly Role[], allowed: readonly Role[]): boolean {
  return userRoles.some((r) => allowed.includes(r));
}

export type WidgetKey = "revenue" | "pending" | "lowStock" | "disputes" | "diagnoses" | "aiUsage" | "setup" | "demand";

/** Pure visibility rule: role + plan. Plan-gated widgets are OMITTED (never locked/teased). */
export function visibleWidgets(roles: readonly Role[], plan: string): WidgetKey[] {
  const out: WidgetKey[] = [];
  if (hasAnyRole(roles, FINANCE_WIDGET_ROLES)) out.push("revenue");
  if (hasAnyRole(roles, ORDER_WIDGET_ROLES)) out.push("pending");
  if (hasAnyRole(roles, PRODUCT_WIDGET_ROLES)) out.push("lowStock");
  if (hasAnyRole(roles, FINANCE_WIDGET_ROLES)) out.push("disputes");
  const owner = hasAnyRole(roles, OWNER_WIDGET_ROLES);
  // AI diagnosis has no per-tenant toggle (11.3): Business plan IS "enabled".
  if (owner && plan === "business") out.push("diagnoses", "aiUsage");
  if (owner) out.push("setup");
  if (hasAnyRole(roles, PRODUCT_WIDGET_ROLES)) out.push("demand");
  return out;
}

// ---- windows: tenant-local month-to-date vs the SAME elapsed span of the previous month -----------------

export interface MonthWindows {
  start: Date;
  end: Date;
  prevStart: Date;
  prevEnd: Date;
}

export function monthToDateWindows(now: Date = new Date(), tz: string = "UTC"): MonthWindows {
  const { y, m, d } = localYmd(now, tz);
  const start = zonedMidnightUtc(y, m, 1, tz);
  const end = zonedMidnightUtc(y, m, d + 1, tz);
  const prevStart = zonedMidnightUtc(y, m - 1, 1, tz);
  // Calendar arithmetic (not a ms span): a DST change inside the current month must not shift the boundary by 1h.
  // Day overflow (e.g. d=31 vs a 30-day prior month) normalises past the month and is clamped to `start`.
  const prevEnd = new Date(Math.min(zonedMidnightUtc(y, m - 1, d + 1, tz).getTime(), start.getTime()));
  return { start, end, prevStart, prevEnd };
}

/** Percent change, or null when the baseline is 0 (no division by zero; UI says "no prior revenue"). */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export async function getRevenueWidget(tenantId: string, now: Date = new Date()) {
  const tz = await getTenantTimezone(tenantId);
  const w = monthToDateWindows(now, tz);
  const [cur, prev] = await Promise.all([
    getRevenueForWindow(tenantId, w.start, w.end),
    getRevenueForWindow(tenantId, w.prevStart, w.prevEnd),
  ]);
  return { revenueMinor: cur.revenueMinor, orderCount: cur.orderCount, currency: cur.currency, previousMinor: prev.revenueMinor, changePercent: percentChange(cur.revenueMinor, prev.revenueMinor), window: w };
}

/** Spec-named alias (12.6): the revenue summary is the Finance 6.6 window query composed for Home. */
export const getRevenueSummary = getRevenueWidget;

export async function getPendingOrdersCount(tenantId: string): Promise<number> {
  // The Orders list "active" view = NON_TERMINAL_STATUSES; the widget counts exactly that set and
  // links to the same page, so the number equals the list's own total.
  const parsed = buildOrderListWhere(tenantId, new URLSearchParams());
  if (!parsed.ok) return 0;
  return withTenantContext(tenantId, (tx) => tx.order.count({ where: parsed.where }));
}

export { getLowStockCount, getOpenDisputeCount };

export interface RecentDiagnosis {
  id: string;
  createdAt: string;
  status: "processing" | "complete" | "failed";
  disease: string | null;
  belowThreshold: boolean;
}

export async function getRecentDiagnoses(tenantId: string, limit = 5): Promise<RecentDiagnosis[]> {
  return withTenantContext(tenantId, async (tx) => {
    const rows = await tx.diagnosisRequest.findMany({
      where: { tenantId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: Math.min(limit, 5),
      select: { id: true, createdAt: true, status: true, detectedDisease: true, belowConfidenceThreshold: true },
    });
    return rows.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), status: r.status, disease: r.detectedDisease, belowThreshold: r.belowConfidenceThreshold }));
  });
}

// ---- live setup checklist (4 conditions, recomputed on every render, never dismissed) ----------

export interface LiveSetupItem {
  key: "branding" | "product" | "payments" | "staff";
  label: string;
  href: string;
  done: boolean;
}

const STAFF_ROLES: Role[] = ["tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"];

export function buildLiveSetupItems(s: { branding: boolean; product: boolean; payments: boolean; staff: boolean }): LiveSetupItem[] {
  return [
    { key: "branding", label: "Set your store branding", href: "/dashboard/settings/branding", done: s.branding },
    { key: "product", label: "Publish at least one product", href: "/dashboard/products/new", done: s.product },
    { key: "payments", label: "Finish connecting payments", href: "/dashboard/billing", done: s.payments },
    { key: "staff", label: "Invite a staff member", href: "/dashboard/staff", done: s.staff },
  ];
}

export async function getLiveSetupItems(tenantId: string): Promise<LiveSetupItem[]> {
  return withTenantContext(tenantId, async (tx) => {
    const [tenant, theme, product, staff] = await Promise.all([
      // stripeOnboardingComplete = Module 8.1's account-status flag (true only when onboarding is COMPLETE).
      tx.tenant.findUnique({ where: { id: tenantId }, select: { stripeOnboardingComplete: true } }),
      tx.tenantTheme.findUnique({ where: { tenantId }, select: { customizedAt: true } }),
      tx.product.count({ where: { tenantId, isActive: true, archivedAt: null }, take: 1 }),
      tx.user.count({ where: { tenantId, roles: { hasSome: STAFF_ROLES }, NOT: { roles: { has: "tenant_owner" } } } }),
    ]);
    return buildLiveSetupItems({
      branding: !!theme?.customizedAt,
      product: product > 0,
      payments: tenant?.stripeOnboardingComplete === true,
      staff: staff > 0,
    });
  });
}

/**
 * Wishlist saves + (Standard+ only) active back-in-stock watchers from Module 12.5's real tables. Two
 * indexed COUNTs (Wishlist(tenantId), StockWatch(tenantId, notifiedAt)); stock watch is never queried
 * below Standard. Errors propagate so the widget shows its error card instead of a misleading empty state.
 */
export async function getDemandCounts(tenantId: string, includeStockWatch: boolean): Promise<{ wishlist: number; stockWatch: number | null }> {
  return withTenantContext(tenantId, async (tx) => {
    const [wishlist, stockWatch] = await Promise.all([
      tx.wishlist.count({ where: { tenantId } }),
      includeStockWatch ? tx.stockWatch.count({ where: { tenantId, notifiedAt: null } }) : Promise.resolve(null),
    ]);
    return { wishlist, stockWatch };
  });
}
