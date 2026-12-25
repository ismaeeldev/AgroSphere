import { NextRequest, NextResponse } from "next/server";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { clientIp } from "@/lib/storefront/customer-api";
import { unsubscribeMarketing } from "@/lib/cart-recovery/unsubscribe";
import { assertNotEditorMutation } from "@/lib/cms/editor-guard";
import { withErrorHandling } from "@/lib/with-error-handling";

// DEC-4 / RFC 8058. The HMAC token in the query string is the credential (no login, no cookies, so no CSRF surface: a mail client
// POSTs `List-Unsubscribe=One-Click` here; the emailed link GETs it). Honoured immediately; idempotent.
async function run(req: NextRequest) {
  const rl = await limit({ prefix: "ratelimit:marketing-unsub", key: clientIp(req), limit: 30, windowSec: 15 * 60, onError: "memory", logTag: "marketing-unsub" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Please try again shortly.") as NextResponse;
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const r = token.length <= 300 ? await unsubscribeMarketing(token) : { ok: false };
  return r;
}

export const POST = withErrorHandling(async (req: NextRequest) => {
  const editorBlocked = assertNotEditorMutation(req); // 17.10 step 10.5 (this route has no CSRF wrapper: RFC 8058 one-click from mail clients)
  if (editorBlocked) return editorBlocked;
  const r = await run(req);
  if (r instanceof NextResponse) return r;
  return NextResponse.json(r.ok ? { ok: true } : { error: "token_invalid" }, { status: r.ok ? 200 : 400, headers: { "Cache-Control": "no-store" } });
});

export const GET = withErrorHandling(async (req: NextRequest) => {
  const r = await run(req);
  if (r instanceof NextResponse) return r;
  const msg = r.ok ? "You have been unsubscribed from marketing emails. You will not receive abandoned-cart reminders or offers again." : "This unsubscribe link is not valid.";
  return new NextResponse(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe</title><body style="font-family:Arial,sans-serif;max-width:480px;margin:15vh auto;padding:0 16px"><p>${msg}</p></body>`, {
    status: r.ok ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
});
