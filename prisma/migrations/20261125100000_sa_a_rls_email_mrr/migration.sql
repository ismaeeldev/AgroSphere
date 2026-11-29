-- SA-A-18: PlatformEmailLog (masked recipient + subject) and PlatformMrrSnapshot (per-tenant revenue) had NO row level security: any
-- app_user query path (e.g. a SQL-injection or a tenant-context bug) could read them. Platform-context-only forced RLS, like JobHealth.
-- MfaRecoveryCode is intentionally left without RLS (read/consumed at login before any tenant/platform context exists; hash-only, user-bound).
ALTER TABLE "PlatformEmailLog" ENABLE ROW LEVEL SECURITY; ALTER TABLE "PlatformEmailLog" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "PlatformEmailLog";
CREATE POLICY platform_only ON "PlatformEmailLog" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
ALTER TABLE "PlatformMrrSnapshot" ENABLE ROW LEVEL SECURITY; ALTER TABLE "PlatformMrrSnapshot" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "PlatformMrrSnapshot";
CREATE POLICY platform_only ON "PlatformMrrSnapshot" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
