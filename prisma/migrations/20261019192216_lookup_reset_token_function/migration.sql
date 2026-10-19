-- Same chicken-and-egg problem Module 3.1 solved for Session -> User (get_user_tenant_context):
-- confirming a password-reset token requires looking up PasswordResetToken BY ITS HASH before
-- the correct tenant context is known — PasswordResetToken's own RLS policy (join-based through
-- User, added in the previous migration) blocks that lookup unconditionally under the ordinary
-- app_user connection with no app.tenant_id/app.is_platform_context set yet.
--
-- A single-purpose SECURITY DEFINER function, narrower than BYPASSRLS, returning only the fields
-- actually needed to validate the token and determine which context to use for the subsequent
-- (properly RLS-scoped) User update.
CREATE OR REPLACE FUNCTION lookup_reset_token(p_token_hash TEXT)
RETURNS TABLE(id TEXT, user_id TEXT, expires_at TIMESTAMP(3), used_at TIMESTAMP(3))
SECURITY DEFINER SET search_path = public AS $$
  SELECT id, "userId", "expiresAt", "usedAt" FROM "PasswordResetToken" WHERE token = p_token_hash;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION lookup_reset_token(TEXT) TO app_user;
