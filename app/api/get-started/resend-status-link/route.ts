import { after, NextRequest, NextResponse } from "next/server";
import { withCsrfCheck } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import { clientIp } from "@/lib/rate-limit/ip";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { signStatusToken } from "@/lib/application-status-token";
import { emailConfirmUrl } from "@/lib/application-email-confirm";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/get-started/resend-status-link { email } - F-106. An applicant who lost the status link asks for a new one. Same non-revealing pattern as the
// draft-link resend: the answer is identical whether or not an application exists, the lookup and email run after the response, 3 per 15 minutes per
// IP and per address. The link only goes to the address already on file for a PENDING or REJECTED application.
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!email || email.length > 254) return NextResponse.json({ error: "invalid_input", message: "Email is required.", retryable: false }, { status: 400 });
  const hit = (key: string) => limit({ prefix: "ratelimit:resend-status", key, limit: 3, windowSec: 900, onError: "memory" });
  const [a, b] = await Promise.all([hit(clientIp(req.headers)), hit(email.toLowerCase())]);
  if (!a.success || !b.success) return rateLimitedResponse(900, "Too many requests — please try again later.") as NextResponse;
  after(async () => {
    try {
      const t = await prisma.tenant.findFirst({ where: { ownerEmail: { equals: email, mode: "insensitive" }, status: { in: ["pending", "rejected"] }, deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, ownerEmail: true, ownerEmailConfirmedAt: true } });
      if (!t?.ownerEmail) return;
      const scheme = /^localhost(:\d+)?$/.test(ROOT_DOMAIN) || ROOT_DOMAIN.endsWith(".localhost") ? "http" : "https";
      const url = `${scheme}://${ROOT_DOMAIN}/get-started/status?token=${signStatusToken(t.id)}`;
      await sendEmailOrThrow({ to: t.ownerEmail, subject: "Your AgroSphere application status link", html: `<p>Here is the link to check the status of the application for <strong>${escapeHtml(t.name)}</strong>:</p><p><a href="${url}">${url}</a></p>${t.ownerEmailConfirmedAt ? "" : `<p><strong>Please confirm this is your email address:</strong> <a href="${emailConfirmUrl(ROOT_DOMAIN, t.id, t.ownerEmail)}">Confirm my email</a>. We cannot approve an application until it is confirmed.</p>`}<p>If you did not ask for this, ignore this email.</p>` });
    } catch (err) {
      console.error("[resend-status-link] failed:", err instanceof Error ? err.name : "error");
    }
  });
  return NextResponse.json({ message: "If an application exists for that email, a new status link has been sent." });
}

export const POST = withErrorHandling(withCsrfCheck(null, handler));
