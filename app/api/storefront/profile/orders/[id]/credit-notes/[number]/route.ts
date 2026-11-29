import { NextRequest, NextResponse } from "next/server";
import { resolveCustomerCaller } from "@/lib/storefront/route-caller";
import { ORDER_ID_PATTERN } from "@/lib/orders/invoice-response";
import { CREDIT_NOTE_NUMBER_PATTERN, creditNotePdfResponse, loadCreditNotePdf } from "@/lib/orders/credit-note-document";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/storefront/profile/orders/[id]/credit-notes/[number] - F-1052. A customer can only download a credit note of an order whose
// customerId is THEIR session user in THEIR storefront's tenant; anything else is the same 404 as "no such credit note".
async function getHandler(req: NextRequest, ...args: unknown[]) {
  const resolved = await resolveCustomerCaller(req);
  if (!resolved.ok) return resolved.response;
  const { params } = args[0] as { params: Promise<{ id: string; number: string }> };
  const { id, number } = await params;
  const notFound = NextResponse.json({ error: "not_found", message: "Credit note not found.", retryable: false }, { status: 404 });
  if (!ORDER_ID_PATTERN.test(id) || !CREDIT_NOTE_NUMBER_PATTERN.test(number)) return notFound;
  const pdf = await loadCreditNotePdf({ tenantId: resolved.caller.tenantId, orderId: id, number: Number(number), customerId: resolved.caller.customer.id });
  return pdf ? creditNotePdfResponse(pdf, Number(number)) : notFound;
}

export const GET = withErrorHandling(getHandler);
