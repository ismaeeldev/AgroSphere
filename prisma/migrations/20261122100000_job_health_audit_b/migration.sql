-- Audit B: per-function background-job health (last healthy invocation / last error). Idempotent. Platform-context RLS only.
CREATE TABLE IF NOT EXISTS "JobHealth" (
  "functionId" TEXT NOT NULL,
  "lastOkAt" TIMESTAMP(3),
  "lastErrorAt" TIMESTAMP(3),
  "lastError" TEXT,
  "okCount" INTEGER NOT NULL DEFAULT 0,
  "errorCount" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "JobHealth_pkey" PRIMARY KEY ("functionId")
);
ALTER TABLE "JobHealth" ENABLE ROW LEVEL SECURITY; ALTER TABLE "JobHealth" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "JobHealth";
CREATE POLICY platform_only ON "JobHealth" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "JobHealth" TO app_user;
