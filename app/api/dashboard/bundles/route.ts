import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { parseBundleInput, BUNDLE_LIMIT_BY_PLAN, bundleSavings } from "@/lib/bundles/shared";
import { wholeAmountCurrencyError } from "@/lib/product-validation";
import { availabilityOf, createBundle, loadBundles } from "@/lib/bundles/server";
import { bundleApiError, guardBundlesRoute, ruleErrorResponse } from "@/lib/bundles/route-guard";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withErrorHandling } from "@/lib/with-error-handling";
import { parseListParams, sliceForPage } from "@/lib/dashboard-list-params";

const BUNDLE_SORTS = ["name", "price", "constituentCount", "createdAt"] as const;
const BUNDLE_STATUSES = ["active", "inactive", "attention"] as const;

async function GETImpl(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const data = await withTenantContext(tenantId, async (tx) => {
    const bundles = await loadBundles(tx, tenantId);
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, defaultCurrency: true } });
    return { bundles, plan: tenant?.plan ?? "startup", currency: tenant?.defaultCurrency ?? "USD" };
  });
  const lp = parseListParams(req.nextUrl.searchParams, { defaultSort: "createdAt", defaultDir: "desc", sorts: BUNDLE_SORTS, statuses: BUNDLE_STATUSES });
  const mapped = data.bundles.map((b) => {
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
  });
  if (!lp.paginated) return NextResponse.json({ limit: BUNDLE_LIMIT_BY_PLAN[data.plan], currency: data.currency, bundles: mapped });

  // Optional URL-driven pagination (?page=&pageSize=<=100&q=&sort=name|price|constituentCount|createdAt&dir=&status=active|inactive|attention).
  // Bundles are plan-capped and loaded with a 500 cap, so filter / sort / slice run over that set; same row shape.
  const q = lp.q.toLowerCase();
  const filtered = mapped.filter((b) => {
    if (q && !b.name.toLowerCase().includes(q)) return false;
    if (lp.status === "attention") return b.needsAttention;
    if (lp.status === "active") return b.isActive && !b.needsAttention;
    if (lp.status === "inactive") return !b.isActive;
    return true;
  });
  const key = (lp.sort ?? "createdAt") as "name" | "price" | "constituentCount" | "createdAt";
  const sign = lp.dir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    const av = a[key];
    const bv = b[key];
    const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
    return c * sign || a.id.localeCompare(b.id);
  });
  const { rows, meta } = sliceForPage(filtered, lp.page, lp.pageSize);
  return NextResponse.json({
    limit: BUNDLE_LIMIT_BY_PLAN[data.plan],
    currency: data.currency,
    bundles: rows,
    page: meta.page,
    pageSize: meta.pageSize,
    total: meta.total,
    pageCount: meta.pageCount,
    totalAll: mapped.length,
  });
}

async function postHandler(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const parsed = parseBundleInput(await req.json().catch(() => null));
  if (!parsed.ok) return bundleApiError(400, "validation_error", parsed.message, { field: parsed.field });
  // F-2102: a zero-decimal store currency takes a whole-number bundle price.
  const cur = await withTenantContext(guard.tenantId, (tx) => tx.tenant.findUnique({ where: { id: guard.tenantId }, select: { defaultCurrency: true } }));
  const curErr = wholeAmountCurrencyError(parsed.data.price, cur?.defaultCurrency ?? "USD", "Bundle price");
  if (curErr) return bundleApiError(400, "validation_error", curErr, { field: "price" });
  try {
    const id = await createBundle(guard.tenantId, parsed.data);
    await writeTenantAudit(guard.tenantId, guard.actor, AUDIT_ACTIONS.BUNDLE_CREATED, { type: "Bundle", id }, { name: parsed.data.name, price: parsed.data.price, constituents: parsed.data.items.length });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    const res = ruleErrorResponse(err);
    if (res) return res;
    throw err;
  }
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, postHandler));

export const GET = withErrorHandling(GETImpl);
