import { NextRequest, NextResponse } from "next/server";
import { resend } from "@/lib/resend";
import { recordSuppressions, suppressionFromEvent, type ProviderEvent } from "@/lib/email-suppression";
import { createLogger } from "@/lib/logger";

// POST /api/webhooks/resend - F-1696. The email provider's delivery events (signature-verified, raw body). A permanent bounce or a spam complaint adds the address
// to EmailSuppression; everything else is acknowledged and ignored. Not CSRF-wrapped (signature-authenticated; proxy.ts excludes /api/webhooks).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 200_000;

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 501 });
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  let event: ProviderEvent;
  try {
    event = resend.webhooks.verify({ payload: raw, headers: { id: req.headers.get("svix-id") ?? "", timestamp: req.headers.get("svix-timestamp") ?? "", signature: req.headers.get("svix-signature") ?? "" }, webhookSecret: secret }) as unknown as ProviderEvent;
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }
  const s = suppressionFromEvent(event);
  if (!s) return NextResponse.json({ received: true, suppressed: 0 });
  const bounce = (event.data?.bounce as { subType?: unknown } | undefined)?.subType;
  const n = await recordSuppressions(s.emails, s.reason, s.reason === "bounced" ? `bounce:${String(bounce ?? "")}` : "spam complaint");
  createLogger({ route: "webhooks/resend" }).info("email_suppressed", { reason: s.reason, count: n });
  return NextResponse.json({ received: true, suppressed: n });
}
