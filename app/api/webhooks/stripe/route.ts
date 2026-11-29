import { NextRequest, NextResponse } from "next/server";
import { receiveStripeWebhook } from "@/lib/stripe/webhook";

// Module 8.3 — the single shared Stripe webhook endpoint. Not CSRF-wrapped (signature-authenticated;
// proxy.ts's matcher also excludes /api/webhooks). Raw body via req.text(): App Router never
// pre-parses it, which Stripe's signature check requires.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 1_000_000;

export async function POST(req: NextRequest) {
  // Reject oversized bodies before reading them (Stripe events are far below 1 MB).
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "payload_too_large", message: "Webhook payload is too large.", retryable: false }, { status: 413 });
  }
  const rawBody = await req.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "payload_too_large", message: "Webhook payload is too large.", retryable: false }, { status: 413 });
  }
  const outcome = await receiveStripeWebhook(rawBody, req.headers.get("stripe-signature"));
  if (outcome.status === 200) return NextResponse.json({ received: true, result: outcome.result });
  return NextResponse.json({ error: outcome.error }, { status: outcome.status });
}
