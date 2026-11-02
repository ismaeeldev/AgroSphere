import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { createTenantResetToken } from "@/lib/password-reset";
import { signStatusToken } from "@/lib/application-status-token";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

// Applicant-facing emails for Module 5.2's review workflow. Shared by the approve route and the
// resend-invite recovery route so both go through ONE token-generation + send path (the Master
// Prompt's "re-sends the invite email using the same token-generation path" requirement).
//
// Both functions THROW on failure (sendEmailOrThrow converts Resend's resolved `{ error }` into a
// thrown Error) — callers run them strictly AFTER their DB transaction commits and decide how a
// failure is surfaced; a failure here never means the approval/rejection itself failed.

export async function sendTenantInviteEmail(params: {
  tenantId: string;
  subdomain: string;
  ownerEmail: string;
  ownerName: string;
}): Promise<void> {
  const { tenantId, subdomain, ownerEmail, ownerName } = params;
  // A password-SET token is the same thing as a password-RESET token for a brand-new account with
  // no passwordHash yet — reuses Module 3.4's token system, no parallel token mechanism.
  const tokenResult = await createTenantResetToken(ownerEmail, tenantId);
  if (!tokenResult) {
    throw new Error(`No tenant_owner User found for ${ownerEmail} on tenant ${tenantId} — cannot issue an invite token.`);
  }
  const setPasswordUrl = `https://${subdomain}.${ROOT_DOMAIN}/reset-password?token=${tokenResult.rawToken}`;
  const stripeUrl = `https://${subdomain}.${ROOT_DOMAIN}/dashboard/billing`; // Module 8.1: the owner starts Stripe onboarding from their own Dashboard (billing page / banner)
  await sendEmailOrThrow({
    to: ownerEmail,
    subject: "Your AgroSphere application has been approved",
    html:
      `<p>Congratulations, ${escapeHtml(ownerName)} — your AgroSphere application has been approved.</p>` +
      `<p>Set your password to get started: <a href="${setPasswordUrl}">${setPasswordUrl}</a></p>` +
      `<p>You can also begin connecting payments here: <a href="${stripeUrl}">Connect Stripe →</a></p>`,
  });
}

// Module 5.4 — notifies an ALREADY-ACTIVE tenant's tenant_owner that a platform_staff member is
// viewing their Dashboard (SRS 2.2.2a's transparency requirement). Distinct audience/lifecycle
// stage from the two applicant-facing functions above (a not-yet-approved/rejected applicant),
// but lives in this same file since it's still "an email to a tenant's designated owner contact"
// — the natural home, not a third notifications file for one function.
//
// Deliberately NEVER called for a platform_owner-initiated impersonation (SRS's explicit
// owner-vs-staff asymmetry) — callers (the impersonate route) only invoke this when the acting
// admin's role is platform_staff, never platform_owner.
export async function sendImpersonationNotificationEmail(params: {
  ownerEmail: string;
  ownerName: string;
  staffName: string;
  reason: string;
  startedAt: Date;
}): Promise<void> {
  const { ownerEmail, ownerName, staffName, reason, startedAt } = params;
  await sendEmailOrThrow({
    to: ownerEmail,
    subject: "An AgroSphere team member viewed your dashboard",
    html:
      `<p>Hi ${escapeHtml(ownerName)},</p>` +
      `<p>${escapeHtml(staffName)} from the AgroSphere team started a read-only, time-boxed ` +
      `(30 minutes max) view of your dashboard at ${startedAt.toISOString()}, for the following reason:</p>` +
      `<p><strong>${escapeHtml(reason)}</strong></p>` +
      `<p>This access is logged and strictly read-only — no changes can be made to your account ` +
      `or data during this session. If anything about this seems unexpected, contact AgroSphere support.</p>`,
  });
}

export async function sendTenantRejectionEmail(params: {
  tenantId: string;
  ownerEmail: string;
  ownerName: string;
  companyName: string;
  reason: string;
}): Promise<void> {
  const { tenantId, ownerEmail, ownerName, companyName, reason } = params;
  const statusUrl = `https://${ROOT_DOMAIN}/get-started/status?token=${signStatusToken(tenantId)}`;
  // `reason` is free text typed by a platform admin — escaped like any other interpolated value.
  await sendEmailOrThrow({
    to: ownerEmail,
    subject: `Update on your AgroSphere application for ${companyName}`,
    html:
      `<p>Hi ${escapeHtml(ownerName)},</p>` +
      `<p>Unfortunately we're unable to approve the application for ${escapeHtml(companyName)} right now.</p>` +
      `<p><strong>Reason:</strong> ${escapeHtml(reason)}</p>` +
      `<p>You can view your application status and submit a new application here: <a href="${statusUrl}">${statusUrl}</a></p>`,
  });
}
