import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { guardBundlesRoute } from "@/lib/bundles/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// Constituent picker: ACTIVE, non-archived products only, search by name, capped at 20.
async function GETImpl(req: NextRequest) {
  const guard = await guardBundlesRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  const products = await withTenantContext(tenantId, (tx) =>
    tx.product.findMany({
      where: { tenantId, isActive: true, archivedAt: null, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) },
      select: { id: true, name: true, price: true, currency: true, stock: true },
      orderBy: { name: "asc" },
      take: 20,
    })
  );
  return NextResponse.json({ products: products.map((p) => ({ ...p, price: Number(p.price) })) });
}

export const GET = withErrorHandling(GETImpl);
