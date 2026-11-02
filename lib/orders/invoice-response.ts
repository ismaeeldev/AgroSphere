import { NextResponse } from "next/server";
import { InvoiceError, generateInvoicePdf, type GenerateInvoiceOptions } from "./generate-invoice";

// Shared by the dashboard and storefront invoice routes (one response contract).
export const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const STATUS: Record<InvoiceError["code"], number> = { not_found: 404, not_available: 409, timeout: 504, storage_failed: 502, render_failed: 500 };

export async function invoiceResponse(orderId: string, opts: GenerateInvoiceOptions): Promise<NextResponse> {
  if (!ORDER_ID_PATTERN.test(orderId)) {
    return NextResponse.json({ error: "not_found", message: "Order not found.", retryable: false }, { status: 404 });
  }
  try {
    const r = await generateInvoicePdf(orderId, opts);
    return NextResponse.json({ pdfUrl: r.pdfUrl, invoiceNumber: r.invoiceNumber, regenerated: r.regenerated }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof InvoiceError) {
      const message = err.code === "not_found" || err.code === "not_available" ? err.message : "Couldn't generate invoice — try again";
      return NextResponse.json(
        { error: err.code, message, retryable: err.code !== "not_found" && err.code !== "not_available" },
        { status: STATUS[err.code], headers: { "Cache-Control": "no-store" } }
      );
    }
    console.error("[invoice] unexpected failure", err instanceof Error ? err.name : "unknown");
    return NextResponse.json({ error: "internal_error", message: "Couldn't generate invoice — try again", retryable: true }, { status: 500 });
  }
}
