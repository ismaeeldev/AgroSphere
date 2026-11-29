import { prisma } from "@/lib/prisma";
import { getGracePeriodDays } from "@/lib/billing/settings";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { createTenantResetToken, INVITE_TOKEN_EXPIRY_MS } from "@/lib/password-reset";
import { signStatusToken } from "@/lib/application-status-token";

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";

// http for localhost / *.localhost (local dev has no TLS), https otherwise.
export function schemeFor(rootDomain: string): "http" | "https" {
  const host = rootDomain.split(":")[0].toLowerCase();
  return host === "localhost" || host.endsWith(".localhost") ? "http" : "https";
}

// Minimal inline-styled shell shared by the applicant emails (email clients ignore <style> blocks / CSS variables).
// A bulletproof button plus a plain-text URL fallback; colours are literal hex because email has no design tokens.
function emailShell(bodyHtml: string): string {
  return (
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2933;max-width:560px;margin:0 auto;padding:24px">' +
    '<p style="margin:0 0 16px;font-size:18px;font-weight:700;color:#14532d">AgroSphere</p>' +
    bodyHtml +
    '<p style="margin:24px 0 0;font-size:12px;color:#6b7280">You received this email because of an application made with this address on AgroSphere.</p>' +
    "</div>"
  );
}
function emailButton(href: string, label: string): string {
  return `<p style="margin:20px 0"><a href="${href}" style="display:inline-block;background:#14532d;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">${label}</a></p>`;
}

// Applicant-facing emails for Module 5.2's review workflow. Shared by the approve route and the
// resend-invite recovery route so both go through ONE token-generation + send path (the Master
// Prompt's "re-sends the invite email using the same token-generation path" requirement).
//
// Both functions THROW on failure (sendEmailOrThrow converts Resend's resolved `{ error }` into a
// thrown Error) — callers run them strictly AFTER their DB transaction commits and decide how a
// failure is surfaced; a failure here never means the approval/rejection itself failed.

/** F-115: the approval email says when the free trial ends and what happens if no plan is started (pure; null trial end = grandfathered store, nothing to say). */
export function trialNoticeHtml(trialEndsAt: Date | null, graceDays: number): string {
  if (!trialEndsAt) return "";
  const date = trialEndsAt.toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
  return `<p><strong>Your free trial runs until ${date}.</strong> Start your monthly plan from the Billing page before then. After the trial there is a grace period of ${graceDays} days; if no plan has been started by the end of it, your store is suspended and your customers see an unavailable page. We remind you by email before that happens.</p>`;
}

export async function sendTenantInviteEmail(params: {
  tenantId: string;
  subdomain: string;
  ownerEmail: string;
  ownerName: string;
}): Promise<void> {
  const { tenantId, subdomain, ownerEmail, ownerName } = params;
  // A password-SET token is the same thing as a password-RESET token for a brand-new account with
  // no passwordHash yet — reuses Module 3.4's token system, no parallel token mechanism.
  const tokenResult = await createTenantResetToken(ownerEmail, tenantId, { ttlMs: INVITE_TOKEN_EXPIRY_MS });
  if (!tokenResult) {
    throw new Error(`No tenant_owner User found for ${ownerEmail} on tenant ${tenantId} — cannot issue an invite token.`);
  }
  const scheme = schemeFor(ROOT_DOMAIN);
  const setPasswordUrl = `${scheme}://${subdomain}.${ROOT_DOMAIN}/reset-password?token=${tokenResult.rawToken}`;
  const loginUrl = `${scheme}://${subdomain}.${ROOT_DOMAIN}/dashboard/login`;
  const trial = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { trialEndsAt: true } });
  const graceDays = await getGracePeriodDays().catch(() => 7);
  const stripeUrl = `${scheme}://${subdomain}.${ROOT_DOMAIN}/dashboard/billing`; // Module 8.1: the owner starts Stripe onboarding from their own Dashboard (billing page / banner)
  await sendEmailOrThrow({
    to: ownerEmail,
    subject: "Your AgroSphere application has been approved",
    html: emailShell(
      `<p>Congratulations, ${escapeHtml(ownerName)} — your AgroSphere application has been approved.</p>` +
        `<p>Set your password to get started:</p>` +
        emailButton(setPasswordUrl, "Set your password") +
        `<p style="font-size:13px;color:#6b7280">Or paste this link into your browser: ${setPasswordUrl}</p>` +
        `<p><strong>This link expires in 72 hours.</strong> If it has expired, open the sign-in page below and choose &quot;Forgot password&quot; to get a new one.</p>` +
        `<p>Sign in to your Dashboard after setting your password: <a href="${loginUrl}">${loginUrl}</a></p>` +
        `<p>Next step, connecting payments (you will be asked to sign in first): <a href="${stripeUrl}">Connect Stripe</a></p>` +
        `<p>Then start your monthly plan from the same Billing page (a secure Stripe checkout; AgroSphere never sees your card): <a href="${stripeUrl}">Start your plan</a></p>` +
        trialNoticeHtml(trial?.trialEndsAt ?? null, graceDays) +
        `<p style="font-size:13px;color:#6b7280">Good to know: AgroSphere takes no commission on your sales. Stripe charges its own card fee (about 2.9% + 30c), passed on at cost with no mark-up. Your only cost to us is your monthly plan.</p>`
    ),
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
  tenantName?: string;
}): Promise<void> {
  const { ownerEmail, ownerName, staffName, reason, startedAt, tenantName } = params;
  const when = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeStyle: "long",
    timeZone: "UTC",
  }).format(startedAt);
  const storeLabel = tenantName ? ` for ${escapeHtml(tenantName)}` : "";
  await sendEmailOrThrow({
    to: ownerEmail,
    subject: "An AgroSphere team member viewed your dashboard",
    html:
      `<p>Hi ${escapeHtml(ownerName)},</p>` +
      `<p>${escapeHtml(staffName)} from the AgroSphere team started a read-only, time-boxed ` +
      `(30 minutes max) view of your dashboard${storeLabel} on ${escapeHtml(when)}, for the following reason:</p>` +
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
  const statusUrl = `${schemeFor(ROOT_DOMAIN)}://${ROOT_DOMAIN}/get-started/status?token=${signStatusToken(tenantId)}`;
  // `reason` is free text typed by a platform admin — escaped like any other interpolated value.
  await sendEmailOrThrow({
    to: ownerEmail,
    subject: `Update on your AgroSphere application for ${companyName}`,
    html: emailShell(
      `<p>Hi ${escapeHtml(ownerName)},</p>` +
        `<p>Unfortunately we're unable to approve the application for ${escapeHtml(companyName)} right now.</p>` +
        `<p><strong>Reason:</strong> ${escapeHtml(reason)}</p>` +
        `<p>You can view your application status and submit a new application here:</p>` +
        emailButton(statusUrl, "View application status")
    ),
  });
}
