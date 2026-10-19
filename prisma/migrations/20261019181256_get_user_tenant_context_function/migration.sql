-- A single-purpose SECURITY DEFINER function resolving a User's tenantId by id, bypassing RLS
-- for exactly this one narrow lookup — see lib/auth-db.ts's resolveUserTenantId() for the full
-- explanation of why this is needed.
--
-- Why this exists: @auth/prisma-adapter's getSessionAndUser(sessionToken) joins Session -> User
-- with no app.tenant_id/app.is_platform_context set (it cannot know the tenant ahead of
-- resolving the user), and the User RLS policy from Module 2.6 blocks that join unconditionally
-- — confirmed directly during Module 3.1's build: the join returned a null User for a real,
-- valid session. `SET LOCAL row_security = off` is not usable here (app_user is neither the
-- table owner nor a superuser, and FORCE ROW LEVEL SECURITY specifically blocks this for
-- non-owner/non-superuser roles). A full BYPASSRLS grant on app_user would defeat Module 2.6's
-- fix entirely. This function is deliberately much narrower: SECURITY DEFINER makes it run with
-- its owner's (neondb_owner's) privileges for this one query only, and it returns ONLY tenantId,
-- never any other User field.
CREATE OR REPLACE FUNCTION get_user_tenant_context(p_user_id TEXT)
RETURNS TABLE(tenant_id TEXT) SECURITY DEFINER SET search_path = public AS $$
  SELECT "tenantId" FROM "User" WHERE id = p_user_id;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION get_user_tenant_context(TEXT) TO app_user;
