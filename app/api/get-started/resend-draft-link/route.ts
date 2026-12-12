import { clientIp } from "@/lib/rate-limit/ip";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { resend, FROM_ADDRESS } from "@/lib/resend";
import { checkResendDraftRateLimit } from "@/lib/get-started-rate-limit";
import { generateDraftToken, hashDraftToken } from "@/lib/draft-token";
import { withErrorHandling } from "@/lib/with-error-handling";
import { schemeFor } from "@/lib/tenant-host";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

// "Continue your application" resume-from-another-device flow (SRS 1.5). Mirrors
// app/api/auth/reset-password/request/route.ts's exact non-revealing-response pattern: the
// response is identical whether or not a matching in-progress draft exists for this email, so a
// caller can never learn via response shape/timing whether a given email has started an
// application — the same account-enumeration protection Module 3.4 already established.
//
// Issues a FRESH draft token here (rather than re-emailing a previously-issued one) — the
// original token may already be sitting in a browser's cookie jar that the applicant no longer
// has access to (that's the whole reason they're requesting this link), so there is no
// "original raw token" to resend even if one wanted to; a new token pointing at the same draft
// row is the only option, and is in fact MORE secure than storing/retrieving a reusable raw
// value anywhere server-side.
async function handler(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : undefined;

  if (!email) {
    return NextResponse.json({ error: "invalid_input", message: "Email is required.", retryable: false }, { status: 400 });
  }

  const ip = clientIp(req.headers);
  const withinLimit = await checkResendDraftRateLimit(ip, email);
  if (!withinLimit) {
    return rateLimitedResponse(900, "Too many requests — please try again later.") as NextResponse; // 3 per 15 min window
  }

  // D-003: lookup, token rotation and email run in after() (same pattern as password reset) so the response time cannot tell an
  // existing draft from a missing one, and the match is case-insensitive + trimmed (ownerEmail is stored exactly as typed).
  const lookupEmail = email.trim();
  after(async () => {
    try {
      const draft = await prisma.tenantApplicationDraft.findFirst({
        where: { ownerEmail: { equals: lookupEmail, mode: "insensitive" } },
        orderBy: { lastActivityAt: "desc" },
      });
      if (!draft) return;
      const rawToken = generateDraftToken();
      await prisma.tenantApplicationDraft.update({
        where: { id: draft.id },
        data: { draftToken: hashDraftToken(rawToken) },
      });
      const resumeUrl = `${schemeFor(ROOT_DOMAIN)}://${ROOT_DOMAIN}/get-started?draftToken=${rawToken}`;
      const { error } = await resend.emails.send({
        from: FROM_ADDRESS,
        to: draft.ownerEmail ?? lookupEmail,
        subject: "Continue your AgroSphere application",
        html: `<p>Pick up your AgroSphere application right where you left off.</p><p><a href="${resumeUrl}">${resumeUrl}</a></p><p>This link works on any device.</p>`,
      });
      if (error) console.error("[resend-draft-link] email failed:", error.message);
    } catch (err) {
      console.error("[resend-draft-link] failed:", err instanceof Error ? err.name : "error");
    }
  });

  // Deliberately identical regardless of whether `draft` was found.
  return NextResponse.json({ message: "If an in-progress application exists for that email, a link has been sent." });
}

// null — Marketing Site root-domain route, no tenant subdomain context.
export const POST = withErrorHandling(withCsrfCheck(null, handler));
