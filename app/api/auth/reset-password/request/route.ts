import { NextRequest, NextResponse } from "next/server";
import { createTenantResetToken } from "@/lib/password-reset";
import { checkResetRateLimit } from "@/lib/reset-rate-limit";
import { resend, FROM_ADDRESS } from "@/lib/resend";
import { withCsrfCheck } from "@/lib/csrf";
import { getCachedTenant } from "@/lib/tenant-cache";

// Tenant-scoped (storefront/dashboard) password-reset request — SRS 5.1.9 point 1. Scoped to
// (email, tenantId-from-current-subdomain): a request on bayer.agrosphere.com can only ever
// target a Bayer-tenant account with that email.
//
// withCsrfCheck wraps OUTSIDE this handler, per lib/csrf.ts's fixed composition order — a forged
// cross-origin request is rejected before any database work runs.
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : undefined;
  const subdomain = req.headers.get("x-tenant-subdomain"); // set by proxy.ts step 7, NOT trusted as authoritative — re-resolve below

  if (!email || !subdomain) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  // Re-resolve the tenant independently rather than trusting the proxy-attached header as
  // authoritative, per SRS 5.1.5's defense-in-depth principle (the same discipline every guard
  // in Module 3.3 follows).
  const tenant = await getCachedTenant(subdomain);
  if (!tenant) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const withinLimit = await checkResetRateLimit(ip, email);
  if (!withinLimit) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const result = await createTenantResetToken(email, tenant.tenantId);

  // Deliberately generic response regardless of whether a matching user was found — SRS 5.1.9's
  // account-enumeration protection. Never reveal via response shape/timing whether this email
  // exists on this tenant, a different tenant, or at all.
  if (result) {
    const resetUrl = `https://${subdomain}.${process.env.ROOT_DOMAIN ?? "localhost:3000"}/reset-password?token=${result.rawToken}`;
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: email,
      subject: "Reset your AgroSphere password",
      html: `<p>Click the link below to reset your password. This link expires in 1 hour.</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
    });
  }

  return NextResponse.json({ message: "If an account exists, a reset link has been sent." });
}

export const POST = withCsrfCheck((req) => req.headers.get("x-tenant-subdomain"), handler);
