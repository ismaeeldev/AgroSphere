import { prisma } from "../prisma";
import { hashSessionToken } from "./session-token";

// One-round-trip read of everything the dashboard guard pipeline needs about a tenant session: the Session row, the LIVE User row and the
// LIVE Tenant row (SQL function get_session_context, migration 20261116090000). Never cached: sessionVersion revocation and the tenant
// suspended/deleted/plan checks are evaluated against the database on every call.
export interface SessionContextRow {
  session_id: string;
  user_id: string;
  expires: Date;
  session_version_at_creation: number | null;
  mfa_verified_at: Date | null;
  is_impersonation: boolean;
  impersonation_session_id: string | null;
  impersonation_tenant_id: string | null;
  user_name: string;
  user_email: string;
  user_tenant_id: string | null;
  user_roles: string[];
  user_mfa_enabled: boolean;
  user_session_version: number;
  user_email_verified: Date | null;
  user_created_at: Date;
  tenant_id: string | null;
  tenant_status: string | null;
  tenant_deleted_at: Date | null;
  tenant_plan: string | null;
  tenant_name: string | null;
  tenant_is_demo: boolean | null;
  stripe_onboarding_complete: boolean | null;
  stripe_connect_account_id: string | null;
  stripe_details_submitted: boolean | null;
}

/** Server-computed, per-request guard data attached to the session object returned by auth() (never read from client input). */
export interface SessionGuardData {
  sessionVersionAtCreation: number | null;
  mfaVerifiedAt: string | null;
  userId: string;
  mfaEnabled: boolean;
  sessionVersion: number;
  /** Effective tenant (the impersonated tenant for an impersonation session); null when the session has no tenant. */
  tenant: { id: string; status: string; deletedAt: string | null; plan: string; name: string; isDemo: boolean; stripeOnboardingComplete: boolean; stripeConnectAccountId: string | null; stripeDetailsSubmitted: boolean } | null;
}

/** `sessionToken` is the RAW cookie value; it is hashed here and only the hash reaches the database (M-3). */
export async function loadSessionContext(sessionToken: string): Promise<SessionContextRow | null> {
  const rows = await prisma.$queryRaw<SessionContextRow[]>`SELECT * FROM get_session_context(${hashSessionToken(sessionToken)})`;
  return rows[0] ?? null;
}

export function guardDataFromRow(r: SessionContextRow): SessionGuardData {
  return {
    sessionVersionAtCreation: r.session_version_at_creation,
    mfaVerifiedAt: r.mfa_verified_at ? r.mfa_verified_at.toISOString() : null,
    userId: r.user_id,
    mfaEnabled: r.user_mfa_enabled,
    sessionVersion: r.user_session_version,
    tenant: r.tenant_id
      ? {
          id: r.tenant_id,
          status: r.tenant_status ?? "",
          deletedAt: r.tenant_deleted_at ? r.tenant_deleted_at.toISOString() : null,
          plan: r.tenant_plan ?? "",
          name: r.tenant_name ?? "",
          isDemo: r.tenant_is_demo === true,
          stripeOnboardingComplete: r.stripe_onboarding_complete === true,
          stripeConnectAccountId: r.stripe_connect_account_id,
          stripeDetailsSubmitted: r.stripe_details_submitted === true,
        }
      : null,
  };
}
