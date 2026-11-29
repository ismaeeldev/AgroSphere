import { withPlatformContext, withTenantContext } from "@/lib/auth-db";

// SD-104: authentication events in the audit trail. Best effort (never blocks or fails a login), no secrets and no raw IP:
// the email is only recorded for FAILED attempts against an unknown account as a short masked form; ids otherwise.
export type AuthEvent = "login_success" | "login_failed" | "login_locked_out" | "logout" | "mfa_failed";
export const AUTH_AUDIT_ACTIONS: Record<AuthEvent, string> = {
  login_success: "auth_login_success",
  login_failed: "auth_login_failed",
  login_locked_out: "auth_login_locked_out",
  logout: "auth_logout",
  mfa_failed: "auth_mfa_failed",
};

const mask = (email: string) => email.replace(/^(.).*(@.*)$/, "$1***$2").slice(0, 80);

export async function writeAuthEvent(e: { event: AuthEvent; scope: "platform" | "tenant"; tenantId?: string | null; userId?: string | null; name?: string | null; email?: string | null; detail?: Record<string, string | number | boolean> }): Promise<void> {
  const data = {
    actorUserId: e.userId ?? null,
    actorNameSnapshot: e.name ?? (e.email ? mask(e.email) : "anonymous"),
    tenantId: e.scope === "tenant" ? (e.tenantId ?? null) : null,
    action: AUTH_AUDIT_ACTIONS[e.event],
    targetType: "Session",
    targetId: e.userId ?? null,
    metadata: { scope: e.scope, ...(e.email && !e.userId ? { email: mask(e.email) } : {}), ...(e.detail ?? {}) },
  };
  try {
    if (e.scope === "tenant" && e.tenantId) await withTenantContext(e.tenantId, (tx) => tx.auditLog.create({ data }));
    else await withPlatformContext((tx) => tx.auditLog.create({ data }));
  } catch (err) {
    console.warn("[audit] auth event write failed:", e.event, err instanceof Error ? err.name : "error");
  }
}
