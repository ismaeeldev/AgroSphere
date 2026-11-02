import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { parseBundleInput, BUNDLE_LIMIT_BY_PLAN, bundleSavings } from "@/lib/bundles/shared";
import { availabilityOf, createBundle, loadBundles } from "@/lib/bundles/server";
import { bundleApiError, guardBundlesRoute, ruleErrorResponse } from "@/lib/bundles/route-guard";

export async function GET(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const data = await withTenantContext(tenantId, async (tx) => {
    const bundles = await loadBundles(tx, tenantId);
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, defaultCurrency: true } });
    return { bundles, plan: tenant?.plan ?? "startup", currency: tenant?.defaultCurrency ?? "USD" };
  });
  return NextResponse.json({
    limit: BUNDLE_LIMIT_BY_PLAN[data.plan],
    currency: data.currency,
    bundles: data.bundles.map((b) => {
      const av = availabilityOf(b);
      const archived = b.bundleItems.filter((i) => i.product.archivedAt || !i.product.isActive);
      const sav = bundleSavings(b.bundleItems.map((i) => ({ price: Number(i.product.price), quantity: i.quantity })), Number(b.bundlePrice));
      return {
        id: b.id,
        name: b.name,
        description: b.description,
        image: b.image,
        price: Number(b.bundlePrice),
        isActive: b.isActive,
        needsAttention: b.needsAttention,
        constituentCount: b.bundleItems.length,
        individualTotal: sav.individualTotal,
        savingsPercent: sav.savingsPercent,
        inStock: av.available,
        maxUnits: av.maxUnits,
        constituents: b.bundleItems.map((i) => ({
          productId: i.productId,
          name: i.product.name,
          quantity: i.quantity,
          price: Number(i.product.price),
          stock: i.product.stock,
          archived: !!i.product.archivedAt || !i.product.isActive,
        })),
        archivedConstituents: archived.map((i) => ({ productId: i.productId, name: i.product.name })),
        createdAt: b.createdAt.toISOString(),
      };
    }),
  });
}

async function postHandler(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const parsed = parseBundleInput(await req.json().catch(() => null));
  if (!parsed.ok) return bundleApiError(400, "validation_error", parsed.message, { field: parsed.field });
  try {
    const id = await createBundle(guard.tenantId, parsed.data);
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    const res = ruleErrorResponse(err);
    if (res) return res;
    throw err;
  }
}

export const POST = withCsrfCheck(null, postHandler);
