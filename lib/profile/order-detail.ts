import type { OrderStatus } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { orderNumberOf } from "./orders-shared";
import { buildOrderTimeline, type StatusChange, type TimelineStep } from "./order-timeline";

// SF2: one order for its owner, with the tracking timeline. Scoped by (id, tenantId, customerId) in the query itself (plus RLS):
// another customer's order, or one on another tenant, is indistinguishable from a missing id (null -> 404).

export type CustomerOrderDetail = {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  currency: string;
  subtotal: number;
  discountAmount: number;
  tax: number;
  total: number;
  refundedAmount: number;
  address: Record<string, string>;
  lines: { name: string; quantity: number; unitPrice: number; bundleName: string | null }[];
  timeline: TimelineStep[];
  /** SD-319 */
  trackingNumber: string | null;
  trackingCarrier: string | null;
};

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export async function getCustomerOrderDetail(tenantId: string, customerId: string, orderId: string): Promise<CustomerOrderDetail | null> {
  if (!ID_PATTERN.test(orderId)) return null;
  const out = await withTenantContext(tenantId, async (tx) => {
    const o = await tx.order.findFirst({
      where: { id: orderId, tenantId, customerId },
      select: {
        id: true,
        createdAt: true,
        status: true,
        currency: true,
        subtotal: true,
        discountAmount: true,
        tax: true,
        total: true,
        refundedAmount: true,
        shippingAddress: true,
        trackingNumber: true,
        trackingCarrier: true,
        items: { orderBy: { id: "asc" }, select: { name: true, price: true, quantity: true, bundleId: true, bundleName: true, bundleQuantity: true, bundleUnitPrice: true } },
      },
    });
    if (!o) return null;
    const audit = await tx.auditLog.findMany({
      where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, metadata: true },
      take: 50,
    });
    return { o, audit };
  });
  if (!out) return null;
  const { o, audit } = out;
  const changes: StatusChange[] = audit.flatMap((a) => {
    const to = (a.metadata as { to?: unknown } | null)?.to;
    return typeof to === "string" ? [{ to: to as OrderStatus, at: a.createdAt.toISOString() }] : [];
  });
  // Bundles collapse to one line (bundleQuantity x bundleUnitPrice), plain products stay per row.
  const lines: CustomerOrderDetail["lines"] = [];
  const seenBundles = new Set<string>();
  for (const i of o.items) {
    if (i.bundleId && i.bundleQuantity != null) {
      if (seenBundles.has(i.bundleId)) continue;
      seenBundles.add(i.bundleId);
      lines.push({ name: i.bundleName ?? i.name, quantity: i.bundleQuantity, unitPrice: Number(i.bundleUnitPrice ?? i.price), bundleName: i.bundleName ?? "Bundle" });
    } else lines.push({ name: i.name, quantity: i.quantity, unitPrice: Number(i.price), bundleName: null });
  }
  const addr = (o.shippingAddress ?? {}) as Record<string, unknown>;
  const address: Record<string, string> = {};
  for (const [k, v] of Object.entries(addr)) if (typeof v === "string" && v.trim()) address[k] = v;
  return {
    id: o.id,
    orderNumber: orderNumberOf(o.id),
    createdAt: o.createdAt.toISOString(),
    status: o.status,
    currency: o.currency,
    subtotal: Number(o.subtotal),
    discountAmount: Number(o.discountAmount),
    tax: Number(o.tax),
    total: Number(o.total),
    refundedAmount: Number(o.refundedAmount),
    address,
    lines,
    trackingNumber: o.trackingNumber,
    trackingCarrier: o.trackingCarrier,
    timeline: buildOrderTimeline(o.status, o.createdAt.toISOString(), changes),
  };
}
