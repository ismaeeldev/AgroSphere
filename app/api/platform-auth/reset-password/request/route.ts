import { NextRequest, NextResponse } from "next/server";
import { createPlatformResetToken } from "@/lib/password-reset";
import { checkResetRateLimit } from "@/lib/reset-rate-limit";
import { resend, FROM_ADDRESS } from "@/lib/resend";
import { withCsrfCheck } from "@/lib/csrf";

// Platform (admin.agrosphere.com) password-reset request — SRS 5.1.9 point 1: "Platform reset
// requests are scoped by email alone." null resolvedSubdomain — this route has no per-tenant
// context; withCsrfCheck's expectedOrigins(null) branch checks against ROOT_DOMAIN/PLATFORM_HOST
// instead.
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : undefined;
  if (!email) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const withinLimit = await checkResetRateLimit(ip, email);
  if (!withinLimit) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const result = await createPlatformResetToken(email);

  if (result) {
    const platformHost = process.env.PLATFORM_HOST ?? `admin.${process.env.ROOT_DOMAIN ?? "localhost:3000"}`;
    const resetUrl = `https://${platformHost}/super-admin/reset-password?token=${result.rawToken}`;
    await resend.emails.send({
      from: FROM_ADDRESS,
      to: email,
      subject: "Reset your AgroSphere platform password",
      html: `<p>Click the link below to reset your password. This link expires in 1 hour.</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
    });
  }

  return NextResponse.json({ message: "If an account exists, a reset link has been sent." });
}

export const POST = withCsrfCheck(null, handler);
