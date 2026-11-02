import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { resend, FROM_ADDRESS, escapeHtml } from "@/lib/resend";
import { notifyPlatformOwner } from "@/lib/notifications/platform";
import { validateDraftToken } from "@/lib/draft-token";
import { signStatusToken } from "@/lib/application-status-token";
import { DRAFT_COOKIE_NAME } from "@/lib/draft-cookie";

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

  const statusToken = signStatusToken(tenantId);
  const statusUrl = `https://${ROOT_DOMAIN}/get-started/status?token=${statusToken}`;

  // allSettled + log, never throw: the Tenant row is already committed at this point, so an email
  // failure must not turn a successful submission into a 500. The platform-owner notification
  // goes through lib/notifications/platform.ts (extracted in Module 5.2 so the overdue-reminder
  // job reuses the same send path) — it throws on a real Resend API error, hence the logging.
  const emailResults = await Promise.allSettled([
    resend.emails.send({
      from: FROM_ADDRESS,
      to: ownerEmail,
      subject: "We've received your AgroSphere application",
      html: `<p>Thanks for applying, ${escapeHtml(ownerName)}. We'll review your application and get back to you soon.</p><p>Check your application status any time: <a href="${statusUrl}">${statusUrl}</a></p>`,
    }),
    notifyPlatformOwner({
      type: "new_application",
      companyName,
      subdomain,
      ownerName,
      ownerEmail,
      plan: selectedPlan,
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
export const POST = withCsrfCheck(null, handler);
