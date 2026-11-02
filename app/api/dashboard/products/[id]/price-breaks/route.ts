import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { withCsrfCheck } from "@/lib/csrf";
import { guardDashboardRoute, type GuardContext } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { withTenantContext } from "@/lib/auth-db";
import { parsePriceBreaks, validatePriceBreaks } from "@/lib/pricing/volume-pricing";

// Module 12.4 (SRS 3.14.10) - Pricing tab persistence. Standard+ (plan-route-map: /dashboard/volume-pricing),
// product_manager / tenant_owner / tenant_admin. The product is always looked up by (id, tenantId), so a
// foreign id is a 404 (no IDOR). Validation is server-authoritative (never trusts the client's resolved
// prices) and the write is one transactional UPDATE of the whole tier list, so concurrent edits are
// last-write-wins at the list level and can never produce a half-merged, invalid set. Orders already
// created keep their snapshotted OrderItem.price; tier edits only affect carts priced afterwards.
const ROLES = ["product_manager", "tenant_owner", "tenant_admin"] as const;

async function guard(req: NextRequest): Promise<{ tenantId: string } | NextResponse> {
  try {
    const ctx: GuardContext = await guardDashboardRoute([...ROLES], req.headers.get("x-tenant-id") ?? "", undefined, undefined, req.method, "/dashboard/volume-pricing");
    return { tenantId: ctx.resolvedTenantId! };
  } catch (err) {
    const res = guardErrorToResponse(err);
    if (res) return res;
    throw err;
  }
}

const notFound = () => NextResponse.json({ error: "not_found", message: "Product not found.", retryable: false }, { status: 404 });

async function getHandler(req: NextRequest, ...args: unknown[]) {
  const g = await guard(req);
  if (g instanceof NextResponse) return g;
  const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
  const p = await withTenantContext(g.tenantId, (tx) => tx.product.findFirst({ where: { id, tenantId: g.tenantId }, select: { price: true, priceBreaks: true } }));
  if (!p) return notFound();
  return NextResponse.json({ basePrice: Number(p.price), priceBreaks: parsePriceBreaks(p.priceBreaks) });
}

async function putHandler(req: NextRequest, ...args: unknown[]) {
  const g = await guard(req);
  if (g instanceof NextResponse) return g;
  const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
  const body = (await req.json().catch(() => null)) as { priceBreaks?: unknown } | null;
  if (!body || typeof body !== "object" || !("priceBreaks" in body)) {
    return NextResponse.json({ error: "validation_error", message: "priceBreaks is required.", retryable: false }, { status: 400 });
  }
  const result = await withTenantContext(g.tenantId, async (tx) => {
    // Row lock so a concurrent price edit cannot slip between validation and write.
    const rows = await tx.$queryRaw<{ price: Prisma.Decimal }[]>`SELECT "price" FROM "Product" WHERE "id" = ${id} AND "tenantId" = ${g.tenantId} FOR UPDATE`;
    if (rows.length === 0) return null;
    const v = validatePriceBreaks(body.priceBreaks, Number(rows[0].price));
    if (!v.ok) return v;
    await tx.product.update({ where: { id }, data: { priceBreaks: v.tiers.length ? (v.tiers as unknown as Prisma.InputJsonValue) : Prisma.DbNull } });
    return v;
  });
  if (result === null) return notFound();
  if (!result.ok) {
    return NextResponse.json({ error: "validation_error", message: result.errors[0].message, errors: result.errors, retryable: false }, { status: 400 });
  }
  return NextResponse.json({ priceBreaks: result.tiers });
}

export const GET = getHandler;
export const PUT = withCsrfCheck(null, putHandler);
