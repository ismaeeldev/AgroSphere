-- Security review M-3. From this release Session.sessionToken stores HMAC-SHA-256(AUTH_SECRET, cookie token) as 64 hex chars (see
-- lib/auth/session-token.ts); the cookie keeps the raw token. get_session_context(p_token) is unchanged: the application now passes the
-- hash. Every existing row holds a RAW token that can never match a hash, so they are deleted (forced re-login). Production has no
-- sessions at launch; on dev this is a one-time sign-out. The unique index on "sessionToken" already exists (Session_sessionToken_key).
DELETE FROM "Session";
COMMENT ON COLUMN "Session"."sessionToken" IS 'HMAC-SHA-256(AUTH_SECRET, raw cookie token), hex. Never the raw token (SECURITY-REVIEW M-3).';
