-- One-round-trip session context for the tenant dashboard guard pipeline (docs/PERFORMANCE-DASHBOARD.md).
--
-- Before: Auth.js' adapter read (Session -> User, blocked by User's RLS), a second Session read, a platform-role check inside a
-- BEGIN/set_config/SELECT/COMMIT transaction (4 round trips on a remote database), the session callback re-reading Session, resolving the
-- tenant, and re-reading the User under the tenant context (4 more), then requireSession re-reading Session again, plus separate Tenant
-- reads for the suspended/deleted/plan guards. ~12-16 round trips, every request, ~290 ms each.
-- After: this single statement returns the Session row, the LIVE User row (sessionVersion, mfaEnabled, roles ...) and the LIVE Tenant row
-- (status, deletedAt, plan ...) for the session's effective tenant. Nothing is cached: revocation (sessionVersion) and suspended/deleted
-- checks are evaluated against the database on every request, exactly as before.
--
-- SECURITY DEFINER, like get_user_tenant_context: it bypasses the User RLS policy for exactly this lookup. It is keyed on the opaque
-- session token (the same secret that is already the Session table's lookup key), so it can return only the one session whose token the
-- caller already holds; it cannot enumerate sessions or users. EXECUTE is granted to app_user only (revoked from PUBLIC).
CREATE OR REPLACE FUNCTION get_session_context(p_token TEXT)
RETURNS TABLE(
  session_id TEXT,
  user_id TEXT,
  expires TIMESTAMP(3),
  session_version_at_creation INTEGER,
  mfa_verified_at TIMESTAMP(3),
  is_impersonation BOOLEAN,
  impersonation_session_id TEXT,
  impersonation_tenant_id TEXT,
  user_name TEXT,
  user_email TEXT,
  user_tenant_id TEXT,
  user_roles TEXT[],
  user_mfa_enabled BOOLEAN,
  user_session_version INTEGER,
  user_email_verified TIMESTAMP(3),
  user_created_at TIMESTAMP(3),
  tenant_id TEXT,
  tenant_status TEXT,
  tenant_deleted_at TIMESTAMP(3),
  tenant_plan TEXT,
  tenant_name TEXT,
  tenant_is_demo BOOLEAN,
  stripe_onboarding_complete BOOLEAN,
  stripe_connect_account_id TEXT,
  stripe_details_submitted BOOLEAN
) SECURITY DEFINER SET search_path = public AS $$
  SELECT s."id"::text, s."userId"::text, s."expires"::timestamp(3), s."sessionVersionAtCreation"::int, s."mfaVerifiedAt"::timestamp(3),
         s."isImpersonation", s."impersonationSessionId"::text, s."impersonationTenantId"::text,
         u."name"::text, u."email"::text, u."tenantId"::text, u."roles"::text[], u."mfaEnabled", u."sessionVersion"::int,
         u."emailVerified"::timestamp(3), u."createdAt"::timestamp(3),
         t."id"::text, t."status"::text, t."deletedAt"::timestamp(3), t."plan"::text, t."name"::text, t."isDemo",
         t."stripeOnboardingComplete", t."stripeConnectAccountId"::text, t."stripeDetailsSubmitted"
  FROM "Session" s
  JOIN "User" u ON u."id" = s."userId"
  LEFT JOIN "Tenant" t ON t."id" = CASE WHEN s."isImpersonation" THEN s."impersonationTenantId" ELSE u."tenantId" END
  WHERE s."sessionToken" = p_token;
$$ LANGUAGE sql STABLE;

REVOKE ALL ON FUNCTION get_session_context(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_session_context(TEXT) TO app_user;
