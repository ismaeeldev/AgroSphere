import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyEmailConfirmToken } from "@/lib/application-email-confirm";
import { signStatusToken } from "@/lib/application-status-token";
import { clientIp } from "@/lib/rate-limit/ip";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET /api/get-started/confirm-email?token= - F-104. The link in the applicant's confirmation email. Verifies the signed token against the address on
// file, records ownerEmailConfirmedAt once (idempotent) and sends the applicant to their status page. A bad or expired link goes to /get-started with
// ?confirm=invalid; nothing about the application is revealed.
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const scheme = () => (/^localhost(:\d+)?$/.test(ROOT_DOMAIN) || ROOT_DOMAIN.endsWith(".localhost") ? "http" : "https");

async function GETImpl(req: NextRequest) {
  const rl = await limit({ prefix: "ratelimit:confirm-email", key: clientIp(req.headers), limit: 30, windowSec: 900, onError: "memory" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many attempts. Try again later.") as NextResponse;
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const fail = () => NextResponse.redirect(`${scheme()}://${ROOT_DOMAIN}/get-started?confirm=invalid`, 303);
  let tenantId: string | null = null;
  try {
    const rawId = Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf-8");
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(rawId)) return fail();
    const t = await prisma.tenant.findUnique({ where: { id: rawId }, select: { id: true, ownerEmail: true, deletedAt: true, ownerEmailConfirmedAt: true } });
    if (!t || !t.ownerEmail || t.deletedAt) return fail();
    tenantId = verifyEmailConfirmToken(token, t.ownerEmail);
    if (tenantId !== t.id) return fail();
    if (!t.ownerEmailConfirmedAt) await prisma.tenant.updateMany({ where: { id: t.id, ownerEmailConfirmedAt: null }, data: { ownerEmailConfirmedAt: new Date() } });
  } catch {
    return fail();
  }
  return NextResponse.redirect(`${scheme()}://${ROOT_DOMAIN}/get-started/status?token=${signStatusToken(tenantId!)}&confirmed=1`, 303);
}

export const GET = withErrorHandling(GETImpl);
