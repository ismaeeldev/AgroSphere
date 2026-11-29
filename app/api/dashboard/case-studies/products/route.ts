import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { guardCaseStudiesRoute } from "@/lib/case-studies/route-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET ?q= - the tenant's own ACTIVE, non-archived products for the editor's product Combobox.
// Narrow by design (id/name/image only) so content_manager, who has no Products access, gets just
// enough to link one.
async function GETImpl(req: NextRequest) {
  const guard = await guardCaseStudiesRoute(req);
  if (!guard.ok) return guard.response;
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  const products = await withTenantContext(guard.tenantId, (tx) =>
    tx.product.findMany({
      where: {
        tenantId: guard.tenantId,
        archivedAt: null,
        isActive: true,
        ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
      },
      select: { id: true, name: true, images: true },
      orderBy: { name: "asc" },
      take: 20,
    })
  );
  return NextResponse.json({ products: products.map((p) => ({ id: p.id, name: p.name, image: p.images[0] ?? null })) });
}

export const GET = withErrorHandling(GETImpl);
