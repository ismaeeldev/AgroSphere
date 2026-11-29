import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withCsrfCheck } from "@/lib/csrf";
import { verifyStatusToken, signStatusToken } from "@/lib/application-status-token";
import { updatePendingApplication, APPLICATION_PLANS } from "@/lib/applications/update-pending";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { clientIp } from "@/lib/rate-limit/ip";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { withErrorHandling } from "@/lib/with-error-handling";

// POST /api/get-started/update { token, ownerEmail?, plan? } - F-102. The applicant corrects the owner email or plan of a PENDING application. The signed
// status token is the credential. A changed email gets a fresh status link at the NEW address and a notice at the OLD one (so a hijack is visible).
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const schema = z.object({ token: z.string().min(1), ownerEmail: z.string().trim().max(254).email().optional(), plan: z.enum(APPLICATION_PLANS).optional() }).refine((v) => v.ownerEmail || v.plan, { message: "Nothing to change." });

async function handler(req: NextRequest) {
  const rl = await limit({ prefix: "ratelimit:application-update", key: clientIp(req.headers), limit: 10, windowSec: 3600, onError: "memory" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds) as NextResponse;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_input", message: "Enter a valid email address or choose a plan.", retryable: false }, { status: 400 });
  const tenantId = verifyStatusToken(parsed.data.token);
  if (!tenantId) return NextResponse.json({ error: "invalid_token", message: "This link is not valid.", retryable: false }, { status: 400 });
  const r = await updatePendingApplication(tenantId, { ownerEmail: parsed.data.ownerEmail, plan: parsed.data.plan });
  if (!r.updated) return NextResponse.json({ error: "not_pending", message: "Only an application that is still under review can be changed.", retryable: false }, { status: 409 });
  if (r.emailChanged) {
    after(async () => {
      const scheme = /^localhost(:\d+)?$/.test(ROOT_DOMAIN) || ROOT_DOMAIN.endsWith(".localhost") ? "http" : "https";
      const url = `${scheme}://${ROOT_DOMAIN}/get-started/status?token=${signStatusToken(tenantId)}`;
      const name = escapeHtml(r.tenantName);
      try {
        await sendEmailOrThrow({ to: r.ownerEmail, subject: "Your AgroSphere application was updated", html: `<p>The owner email for <strong>${name}</strong> was changed to this address. Check the status of your application here:</p><p><a href="${url}">${url}</a></p><p>If you did not do this, ignore this email.</p>` });
        if (r.previousEmail) await sendEmailOrThrow({ to: r.previousEmail, subject: "The owner email on your AgroSphere application changed", html: `<p>The owner email for <strong>${name}</strong> was changed to a different address. If this was not you, contact AgroSphere sales right away.</p>` });
      } catch (err) {
        console.error("[application-update] email failed:", err instanceof Error ? err.name : "error");
      }
    });
  }
  return NextResponse.json({ success: true, emailChanged: r.emailChanged, planChanged: r.planChanged });
}

export const POST = withErrorHandling(withCsrfCheck(null, handler));
