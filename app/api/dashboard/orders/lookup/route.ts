import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { guardOrdersRoute, apiError } from "@/lib/orders/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET ?type=customers|products&q=... — search backing /dashboard/orders/new's customer combobox
// and product line-item builder. A separate, ORDER_ROLES-gated read (not /api/dashboard/products,
// which is product_manager-scoped and correctly closed to order_manager).
async function GETImpl(req: NextRequest) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders/new");
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  const type = req.nextUrl.searchParams.get("type");
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);

  if (type === "customers") {
    const customers = await withTenantContext(tenantId, (tx) =>
      tx.user.findMany({
        where: {
          tenantId,
          roles: { has: "customer" },
          ...(q
            ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] }
            : {}),
        },
        orderBy: { name: "asc" },
        take: 10,
        select: { id: true, name: true, email: true },
      })
    );
    return NextResponse.json({ customers });
  }

  if (type === "products") {
    const products = await withTenantContext(tenantId, (tx) =>
      tx.product.findMany({
        where: {
          tenantId,
          isActive: true,
          archivedAt: null,
          ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] } : {}),
        },
        orderBy: { name: "asc" },
        take: 20,
        select: {
          id: true,
          name: true,
          sku: true,
          price: true,
          currency: true,
          stock: true,
          images: true,
          requiresApplicatorCredential: true,
        },
      })
    );
    return NextResponse.json({
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        price: Number(p.price),
        currency: p.currency,
        stock: p.stock,
        image: p.images[0] ?? null,
        requiresApplicatorCredential: p.requiresApplicatorCredential,
      })),
    });
  }

  return apiError(400, "validation_error", "type must be 'customers' or 'products'.");
}

export const GET = withErrorHandling(GETImpl);
