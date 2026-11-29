import { subdomainRuleError } from "@/lib/reserved-subdomains";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { notifyPlatformOwner } from "@/lib/notifications/platform";
import { validateDraftToken } from "@/lib/draft-token";
import { signStatusToken } from "@/lib/application-status-token";
import { emailConfirmUrl } from "@/lib/application-email-confirm";
import { schemeFor } from "@/lib/notifications/tenant-applicant";
import { DRAFT_COOKIE_NAME } from "@/lib/draft-cookie";
import { withErrorHandling } from "@/lib/with-error-handling";
import { z } from "zod";
import { clientIp } from "@/lib/rate-limit/ip";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { checkApplicationSubmitRateLimit } from "@/lib/get-started-rate-limit";
import { assertLegalPublished, LegalNotPublishedError, recordTermsAcceptance } from "@/lib/legal-acceptance";

// Re-validated here (not only in the wizard / save-draft): a draft saved before save-draft validated, or by a direct POST,
// must never become a Tenant row, a platform-owner email and an email to an arbitrary address.
const submitSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  ownerEmail: z.string().trim().max(254).email(),
  businessCategory: z.string().trim().min(1).max(80),
  selectedPlan: z.enum(["startup", "standard", "business"]),
});

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

function required(value: string | null | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

// Final submission (SRS 1.5 / 2.2.1). Validates all fields, atomically creates the Tenant row
// (status: pending), and on the specific subdomain-unique-constraint race, returns the exact
// state-conflict error while preserving the rest of the draft so the applicant only has to
// change the one field — per Master Prompt step 8 and SRS 1.5's "Subdomain race condition"
// section. This route does NOT create a User row for the owner — SRS 1.5's own collected-fields
// list and this sub-module's Master Prompt step 8 both only describe creating the Tenant row;
// the owner's actual login account is provisioned at Module 5's approval step (SRS 2.2.1), not
// at application time, since an unapproved applicant should not have a live account.
async function handler(req: NextRequest) {
  const rawToken = req.cookies.get(DRAFT_COOKIE_NAME)?.value;
  const draft = rawToken ? await validateDraftToken(rawToken) : null;

  if (!draft) {
    return NextResponse.json(
      { error: "invalid_input", message: "Your application session has expired. Please start again.", retryable: false },
      { status: 400 }
    );
  }

  // SRS 1.5/1.9: submitting is an explicit acceptance of the Terms of Service, Privacy Policy and DPA. Enforced HERE (a checkbox alone is not a control).
  const body = (await req.json().catch(() => null)) as { acceptedTerms?: unknown } | null;
  if (body?.acceptedTerms !== true) {
    return NextResponse.json(
      { error: "validation_error", message: "Please accept the Terms of Service, Privacy Policy and DPA to submit.", retryable: false, fieldErrors: { acceptedTerms: ["Please accept the Terms of Service, Privacy Policy and DPA to submit."] } },
      { status: 400 }
    );
  }

  const companyName = required(draft.companyName);
  const subdomain = required(draft.desiredSubdomain);
  const ownerName = required(draft.ownerName);
  const ownerEmail = required(draft.ownerEmail);
  const businessCategory = required(draft.businessCategory);
  const selectedPlan = draft.selectedPlan;

  if (!companyName || !subdomain || !ownerName || !ownerEmail || !businessCategory || !selectedPlan) {
    return NextResponse.json(
      { error: "validation_error", message: "Please complete all required fields before submitting.", retryable: false },
      { status: 400 }
    );
  }

  const valid = submitSchema.safeParse({ companyName, ownerName, ownerEmail, businessCategory, selectedPlan });
  if (!valid.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of valid.error.issues) (fieldErrors[String(i.path[0] ?? "_form")] ??= []).push(i.message);
    return NextResponse.json({ error: "validation_error", message: "Please check your details and try again.", retryable: false, fieldErrors }, { status: 400 });
  }

  // Abuse limit BEFORE any write or email (5/h per IP, 3/h per applicant email).
  // F-107: a reserved/invalid subdomain is a pure rule check, so it is refused BEFORE the budget is spent.
  const subdomainProblem = subdomainRuleError(subdomain);
  if (subdomainProblem) {
    return NextResponse.json({ error: "subdomain_taken", message: subdomainProblem, retryable: false }, { status: 409 });
  }
  const rl = await checkApplicationSubmitRateLimit(clientIp(req.headers), ownerEmail);
  if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds, "Too many applications from this connection — please try again later.") as NextResponse;

  // SD-116: never accept an application while a required legal document has no published version (acceptance would pin null).
  try {
    await assertLegalPublished();
  } catch (e) {
    if (e instanceof LegalNotPublishedError) {
      return NextResponse.json({ error: "legal_unavailable", message: "Applications are temporarily unavailable. Please try again later.", retryable: true }, { status: 503, headers: { "Retry-After": "300" } });
    }
    throw e;
  }

  // F-100: the live list price of the chosen plan right now = what the pricing page and the wizard showed (both read the Plan table).
  const shownPlan = await prisma.plan.findUnique({ where: { tier: selectedPlan }, select: { listPrice: true } }).catch(() => null);
  const appliedPriceMinor = shownPlan ? Math.round(Number(shownPlan.listPrice) * 100) : null;

  let tenantId: string;
  try {
    const tenant = await prisma.tenant.create({
      data: {
        name: companyName,
        subdomain,
        businessCategory,
        businessRegistrationNumber: draft.businessRegistrationNumber,
        // Persisted on Tenant (not just read from the draft) because the draft row is deleted
        // below on success — Module 5.2's approval step needs this to create the tenant_owner
        // User and send the invite email, long after this draft is gone.
        ownerName,
        ownerEmail,
        plan: selectedPlan,
        ...(appliedPriceMinor !== null ? { appliedPriceMinor, appliedPriceAt: new Date() } : {}),
        status: "pending",
        pendingSince: new Date(),
        regulatoryReviewStatus: draft.regulatoryDeclaration ? "pending" : "not_required",
      },
    });
    tenantId = tenant.id;
  } catch (e) {
    // The specific, exact race-condition error SRS 1.5 calls for — a state-conflict class
    // error (409, retryable: false), with the rest of the draft data left untouched (we never
    // delete the draft row on this failure path, only on a genuinely successful submission).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      // F-101: a lost response on the first submit leaves the applicant's OWN pending row holding the subdomain.
      // A retry by the same owner email is the same application, not a conflict: answer success again.
      const mine = await prisma.tenant.findUnique({ where: { subdomain }, select: { id: true, status: true, ownerEmail: true } }).catch(() => null);
      if (mine && mine.status === "pending" && (mine.ownerEmail ?? "").toLowerCase() === ownerEmail.toLowerCase()) {
        const retryStatusUrl = `${schemeFor(ROOT_DOMAIN)}://${ROOT_DOMAIN}/get-started/status?token=${signStatusToken(mine.id)}`;
        await prisma.tenantApplicationDraft.delete({ where: { id: draft.id } }).catch(() => {});
        const again = NextResponse.json({ ok: true, statusUrl: retryStatusUrl, alreadySubmitted: true });
        again.cookies.delete(DRAFT_COOKIE_NAME);
        return again;
      }
      return NextResponse.json(
        {
          error: "subdomain_taken",
          message: "This subdomain was just taken — please choose another.",
          retryable: false,
        },
        { status: 409 }
      );
    }
    throw e;
  }

  // Legal evidence: which version of each document the applicant accepted. Failure must not undo the committed application.
  await recordTermsAcceptance(tenantId, ownerEmail).catch((err) => console.error(`Terms acceptance record failed for tenant ${tenantId}:`, err));

  const statusToken = signStatusToken(tenantId);
  const statusUrl = `${schemeFor(ROOT_DOMAIN)}://${ROOT_DOMAIN}/get-started/status?token=${statusToken}`;

  // allSettled + log, never throw: the Tenant row is already committed at this point, so an email
  // failure must not turn a successful submission into a 500. The platform-owner notification
  // goes through lib/notifications/platform.ts (extracted in Module 5.2 so the overdue-reminder
  // job reuses the same send path) — it throws on a real Resend API error, hence the logging.
  const emailResults = await Promise.allSettled([
    // F-103: sendEmailOrThrow turns a Resend { error } into a rejection so the logging loop below sees it.
    sendEmailOrThrow({
      to: ownerEmail,
      subject: "We've received your AgroSphere application",
      html: `<p>Thanks for applying, ${escapeHtml(ownerName)}. We'll review your application and get back to you soon.</p><p><strong>Please confirm this is your email address:</strong> <a href="${emailConfirmUrl(ROOT_DOMAIN, tenantId, ownerEmail)}">Confirm my email</a>. We cannot approve an application until it is confirmed.</p><p>Check your application status any time: <a href="${statusUrl}">${statusUrl}</a></p>`,
    }),
    notifyPlatformOwner({
      type: "new_application",
      companyName,
      subdomain,
      ownerName,
      ownerEmail,
      plan: selectedPlan,
      tenantId,
    }),
  ]);
  for (const r of emailResults) {
    if (r.status === "rejected") console.error(`Signup notification email failed for tenant ${tenantId}:`, r.reason);
  }

  // Only deleted on genuine success — the race-condition failure path above never reaches here.
  await prisma.tenantApplicationDraft.delete({ where: { id: draft.id } }).catch(() => {});

  const res = NextResponse.json({ ok: true, statusUrl });
  res.cookies.delete(DRAFT_COOKIE_NAME);
  return res;
}

// null — Marketing Site root-domain route, no tenant subdomain context.
export const POST = withErrorHandling(withCsrfCheck(null, handler));
