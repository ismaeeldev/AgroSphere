import { NextRequest, NextResponse } from "next/server";
import { verifyStockWatchToken } from "@/lib/stock-watch/token";
import { cancelStockWatchById } from "@/lib/stock-watch/stock-watch";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 12.5 - login-free unsubscribe from the back-in-stock email. The HMAC-signed token is the only
// authority (tenant + watch id); a bad token reveals nothing. Idempotent.
async function GETImpl(req: NextRequest) {
  const parsed = verifyStockWatchToken(req.nextUrl.searchParams.get("token"));
  if (!parsed) return page("This link is invalid or has expired.", 400);
  await cancelStockWatchById(parsed.tenantId, parsed.watchId);
  return page("You will not be notified about this product again.", 200);
}

function page(message: string, status: number) {
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Notifications</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">Notifications</h1><p role="status">${message}</p></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } }
  );
}

export const GET = withErrorHandling(GETImpl);
