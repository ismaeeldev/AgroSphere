import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { writeTenantAudit } from "@/lib/audit/write";
import { withEmailTenant } from "@/lib/demo/email-policy";
import { createPlatformResetToken, createTenantResetToken, type ConfirmResetResult } from "@/lib/password-reset";
import { buildPasswordChangedEmail, buildResetEmail, type ResetAudience } from "@/lib/password-reset-email";
import { schemeFor } from "@/lib/notifications/tenant-applicant";

// The work behind the forgot-password request routes. The routes answer the generic "if an account exists" response FIRST and run this
// inside after(): the lookup, token insert and email send therefore cost the caller nothing, so response time cannot tell an existing
// account from an unknown one. The link host is built ONLY from trusted config (ROOT_DOMAIN / PLATFORM_HOST) plus a tenant subdomain
// that was resolved against the tenants table: no request header (Host, X-Forwarded-*, Origin) can steer it.
export type ResetMail = { to: string; subject: string; html: string; text: string };
export type ResetSender = (mail: ResetMail) => Promise<void>;

const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const rootDomain = () => process.env.ROOT_DOMAIN ?? "localhost:3000";
const platformHost = () => process.env.PLATFORM_HOST ?? `admin.${rootDomain()}`;

export const tenantOrigin = (subdomain: string) => `${schemeFor(rootDomain())}://${subdomain}.${rootDomain()}`;
export const platformOrigin = () => `${schemeFor(platformHost())}://${platformHost()}`;

export const defaultResetSender: ResetSender = async (mail) => {
  const { resend, FROM_ADDRESS } = await import("@/lib/resend");
  try {
    const { error } = await resend.emails.send({ from: FROM_ADDRESS, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
    if (error) console.error("[password-reset] email rejected by the mail provider:", error.name);
  } catch (err) {
    console.error("[password-reset] email send failed:", err instanceof Error ? err.name : "unknown");
  }
};

const audienceOf = (roles: string[]): ResetAudience => (roles.every((r) => r === "customer") ? "customer" : "staff");

export type TenantResetTarget = { tenantId: string; subdomain: string; status: string; isDeleted: boolean };
export type ResetRequestOutcome = { sent: boolean; reason?: "tenant_inactive" | "no_account" | "bad_subdomain" };

/** Tenant (dashboard staff + storefront customers) request. Suspended / deleted / not-yet-active stores issue no link (same silent outcome as an unknown email). */
export async function processTenantResetRequest(email: string, tenant: TenantResetTarget, send: ResetSender = defaultResetSender): Promise<ResetRequestOutcome> {
  if (tenant.status !== "active" || tenant.isDeleted) return { sent: false, reason: "tenant_inactive" };
  if (!SUBDOMAIN_RE.test(tenant.subdomain)) return { sent: false, reason: "bad_subdomain" };
  const made = await createTenantResetToken(email, tenant.tenantId);
  if (!made) return { sent: false, reason: "no_account" };
  const audience = audienceOf(made.roles);
  const mail = buildResetEmail(audience, `${tenantOrigin(tenant.subdomain)}/reset-password?token=${made.rawToken}`);
  await withEmailTenant(tenant.tenantId, () => send({ to: email, ...mail }));
  await writeTenantAudit(tenant.tenantId, { id: made.userId, name: made.name || email }, AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED, { type: "User", id: made.userId }, { audience });
  return { sent: true };
}

/** Platform (platform_owner / platform_staff) request: email alone, tenantId null, platform role required. */
export async function processPlatformResetRequest(email: string, send: ResetSender = defaultResetSender): Promise<ResetRequestOutcome> {
  const made = await createPlatformResetToken(email);
  if (!made) return { sent: false, reason: "no_account" };
  const mail = buildResetEmail("platform", `${platformOrigin()}/super-admin/reset-password?token=${made.rawToken}`);
  await send({ to: email, ...mail });
  await writePlatformRequestAudit(made.userId, made.name || email);
  return { sent: true };
}

async function writePlatformRequestAudit(userId: string, name: string) {
  try {
    const { withPlatformContext } = await import("@/lib/auth-db");
    await withPlatformContext((tx) =>
      tx.auditLog.create({ data: { actorUserId: userId, actorNameSnapshot: name, tenantId: null, action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED, targetType: "User", targetId: userId, metadata: { audience: "platform" } } }),
    );
  } catch (err) {
    console.warn("[audit] write failed:", AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED, err instanceof Error ? err.name : "error");
  }
}

/** "Your password was changed" notice + best-effort clearing of the sign-in backoff for the confirming client. Never throws. */
export async function afterPasswordReset(done: Extract<ConfirmResetResult, { ok: true }>, ctx: { subdomain: string | null; ip: string }, send: ResetSender = defaultResetSender): Promise<void> {
  try {
    const platform = done.tenantId === null;
    const audience: ResetAudience = platform ? "platform" : audienceOf(done.roles);
    const signIn = platform ? `${platformOrigin()}/super-admin/login` : `${tenantOrigin(ctx.subdomain ?? "")}${audience === "customer" ? "/login" : "/dashboard/login"}`;
    const mail = buildPasswordChangedEmail(audience, signIn);
    if (done.tenantId) await withEmailTenant(done.tenantId, () => send({ to: done.email, ...mail }));
    else await send({ to: done.email, ...mail });
  } catch (err) {
    console.error("[password-reset] changed-notice failed:", err instanceof Error ? err.name : "unknown");
  }
  try {
    const { loginBackoff, loginBackoffId } = await import("@/lib/rate-limit/backoff");
    const scope = done.tenantId === null ? "platform" : done.roles.every((r) => r === "customer") ? "customer" : "tenant";
    await loginBackoff().recordSuccess(loginBackoffId(scope, done.email, ctx.ip));
  } catch {
    // best effort: the backoff is per account+IP and expires on its own
  }
}
