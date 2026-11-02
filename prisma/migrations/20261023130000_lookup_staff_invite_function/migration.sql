-- Module 6.1 bugfix: accept-invite resolves a StaffInvite BY ITS TOKEN before any tenant context
-- is known (the invitee has no session yet) — StaffInvite's own RLS policy (tenant_isolation,
-- added in the 20261023120000_staff_management_6_1 migration) blocks that lookup unconditionally
-- under the ordinary app_user connection with no app.tenant_id set yet, the identical
-- chicken-and-egg shape Module 3.1's lookup_reset_token / get_user_tenant_context functions solve
-- for PasswordResetToken and Session -> User. Confirmed directly during live verification: every
-- accept-invite request returned 404 invalid_token for a genuinely valid, freshly-created invite,
-- because the unscoped prisma.staffInvite.findUnique() silently returned null under RLS.
--
-- A single-purpose SECURITY DEFINER function, narrower than BYPASSRLS, returning only the fields
-- needed to validate the token and determine which tenant context to use for the subsequent
-- (properly RLS-scoped) transaction.
CREATE OR REPLACE FUNCTION lookup_staff_invite(p_token_hash TEXT)
RETURNS TABLE(id TEXT, tenant_id TEXT, email TEXT, roles "Role"[], expires_at TIMESTAMP(3), accepted_at TIMESTAMP(3), cancelled_at TIMESTAMP(3))
SECURITY DEFINER SET search_path = public AS $$
  SELECT id, "tenantId", email, roles, "expiresAt", "acceptedAt", "cancelledAt" FROM "StaffInvite" WHERE token = p_token_hash;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION lookup_staff_invite(TEXT) TO app_user;
