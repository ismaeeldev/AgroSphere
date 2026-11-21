"use server";

import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { withTenantContext } from "@/lib/auth-db";
import { requirePlan } from "@/lib/guards/require-plan";
import { describeVolumeResolution } from "@/lib/pricing/volume-pricing";

// Module 12.4 - server-authoritative quote for the product-page stepper. Read-only, tenant from the
// request subdomain, plan re-verified here (tiers never apply below Standard).
export type VolumeQuote =
  | { ok: true; quantity: number; unitCents: number; lineCents: number; tierMinQty: number | null }
  | { ok: false; message: string };

export async function quoteVolumePriceAction(productId: string, quantity: number): Promise<VolumeQuote> {
  if (typeof productId !== "string" || productId.length === 0 || productId.length > 64 || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return { ok: false, message: "Choose a quantity between 1 and 999." };
  }
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return { ok: false, message: "This store is currently unavailable." };
  const { tenantId } = resolved.tenant;
  const [enabled, p] = await Promise.all([
    requirePlan(tenantId, "standard"),
    withTenantContext(tenantId, (tx) =>
      tx.product.findFirst({ where: { id: productId, tenantId, isActive: true, archivedAt: null }, select: { price: true, priceBreaks: true } })
    ),
  ]);
  if (!p) return { ok: false, message: "This product is no longer available." };
  const r = describeVolumeResolution(Number(p.price), p.priceBreaks, quantity, undefined, enabled);
  return { ok: true, quantity, unitCents: r.unitCents, lineCents: r.lineCents, tierMinQty: r.tierMinQty };
}
