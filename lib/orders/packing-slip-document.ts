import { lineTraceDetail } from "@/lib/orders/line-trace-detail";
import { withTenantContext } from "@/lib/auth-db";
import { renderPackingSlipPdf, type PackingSlipData } from "./packing-slip-pdf";

// F-1336: load an order's packing slip data (tenant-scoped) and render the PDF on demand; nothing is stored.
export async function loadPackingSlipPdf(p: { tenantId: string; orderId: string }): Promise<Buffer | null> {
  const data = await withTenantContext(p.tenantId, async (tx): Promise<PackingSlipData | null> => {
    const o = await tx.order.findFirst({
      where: { id: p.orderId, tenantId: p.tenantId, status: { notIn: ["pending", "payment_failed"] } },
      select: {
        id: true, createdAt: true, shippingAddress: true, trackingNumber: true, trackingCarrier: true, applicatorCredentialRef: true, credentialVerifiedAt: true,
        customer: { select: { name: true } },
        items: { orderBy: { id: "asc" }, select: { name: true, quantity: true, lotNumber: true, lotExpiryDate: true, registrationNumber: true, regulatoryClass: true, product: { select: { sku: true, regulatoryClass: true, dangerousGoods: true } } } },
      },
    });
    if (!o) return null;
    const t = await tx.tenant.findUniqueOrThrow({ where: { id: p.tenantId }, select: { name: true, supportEmail: true, timezone: true, theme: { select: { primaryColor: true } } } });
    return {
      orderId: o.id,
      createdAt: o.createdAt.toISOString(),
      ...(t.timezone && t.timezone !== "UTC" ? { timezone: t.timezone } : {}),
      tenantName: t.name,
      primaryColor: t.theme?.primaryColor ?? "#1B5E20",
      supportEmail: t.supportEmail,
      customerName: o.customer?.name ?? "Customer",
      shippingAddress: o.shippingAddress,
      trackingNumber: o.trackingNumber,
      trackingCarrier: o.trackingCarrier,
      licenceRef: o.applicatorCredentialRef,
      licenceVerified: !!o.credentialVerifiedAt,
      lines: o.items.map((i) => ({ name: i.name, quantity: i.quantity, sku: i.product.sku, lot: i.lotNumber, trace: lineTraceDetail({ lotExpiryDate: i.lotExpiryDate, registrationNumber: i.registrationNumber }), restricted: (i.regulatoryClass ?? i.product.regulatoryClass) === "restricted_use", dangerous: i.product.dangerousGoods })),
    };
  });
  return data ? renderPackingSlipPdf(data) : null;
}
