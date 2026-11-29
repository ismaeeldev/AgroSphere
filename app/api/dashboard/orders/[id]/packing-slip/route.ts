import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute } from "@/lib/orders/route-guard";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { loadPackingSlipPdf } from "@/lib/orders/packing-slip-document";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/orders/[id]/packing-slip - F-1336. Order staff download the packing slip (no prices) of their own tenant's paid order.
async function getHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders");
  if (!guard.ok) return guard.response;
  const { params } = args[0] as { params: Promise<{ id: string }> };
  const { id } = await params;
  const notFound = NextResponse.json({ error: "not_found", message: "Order not found.", retryable: false }, { status: 404 });
  if (!ORDER_ID_PATTERN.test(id)) return notFound;
  const pdf = await loadPackingSlipPdf({ tenantId: guard.tenantId, orderId: id });
  if (!pdf) return notFound;
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="packing-slip-${id.slice(-8).toUpperCase()}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const GET = withErrorHandling(getHandler);
