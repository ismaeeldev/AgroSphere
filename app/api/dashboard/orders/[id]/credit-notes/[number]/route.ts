import { NextRequest, NextResponse } from "next/server";
import { guardOrdersRoute, ORDER_DETAIL_READ_ROLES } from "@/lib/orders/route-guard";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { CREDIT_NOTE_NUMBER_PATTERN, creditNotePdfResponse, loadCreditNotePdf } from "@/lib/orders/credit-note-document";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/dashboard/orders/[id]/credit-notes/[number] - F-1052. Staff with order-detail access download the PDF of one credit note of
// their own tenant's order (tenant comes from the guard, never from the client). Read-only, so no CSRF token is needed.
async function getHandler(req: NextRequest, ...args: unknown[]) {
  const guard = await guardOrdersRoute(req, "/dashboard/orders", ORDER_DETAIL_READ_ROLES);
  if (!guard.ok) return guard.response;
  const { params } = args[0] as { params: Promise<{ id: string; number: string }> };
  const { id, number } = await params;
  const notFound = NextResponse.json({ error: "not_found", message: "Credit note not found.", retryable: false }, { status: 404 });
  if (!ORDER_ID_PATTERN.test(id) || !CREDIT_NOTE_NUMBER_PATTERN.test(number)) return notFound;
  const pdf = await loadCreditNotePdf({ tenantId: guard.tenantId, orderId: id, number: Number(number) });
  return pdf ? creditNotePdfResponse(pdf, Number(number)) : notFound;
}

export const GET = withErrorHandling(getHandler);
