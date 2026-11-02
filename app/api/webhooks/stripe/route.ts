import { NextRequest, NextResponse } from "next/server";
import { receiveStripeWebhook } from "@/lib/stripe/webhook";

// Module 8.3 — the single shared Stripe webhook endpoint. Not CSRF-wrapped (signature-authenticated;
// proxy.ts's matcher also excludes /api/webhooks). Raw body via req.text(): App Router never
// pre-parses it, which Stripe's signature check requires.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const outcome = await receiveStripeWebhook(rawBody, req.headers.get("stripe-signature"));
  if (outcome.status === 200) return NextResponse.json({ received: true, result: outcome.result });
  return NextResponse.json({ error: outcome.error }, { status: outcome.status });
}
