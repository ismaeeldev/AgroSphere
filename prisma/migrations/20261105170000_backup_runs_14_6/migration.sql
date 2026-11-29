-- Module 14.6 (SRS 5.12): logical backup run log. Idempotent. Platform-context RLS only.
CREATE TABLE IF NOT EXISTS "BackupRun" (
  "id" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'running',
  "trigger" TEXT NOT NULL DEFAULT 'cron',
  "sizeBytes" INTEGER,
  "objectKey" TEXT,
  "checksum" TEXT,
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "prunedCount" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  CONSTRAINT "BackupRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BackupRun_status" CHECK ("status" IN ('running','success','failed'))
);
CREATE INDEX IF NOT EXISTS "BackupRun_startedAt_idx" ON "BackupRun"("startedAt");
ALTER TABLE "BackupRun" ENABLE ROW LEVEL SECURITY; ALTER TABLE "BackupRun" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "BackupRun";
CREATE POLICY platform_only ON "BackupRun" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "BackupRun" TO app_user;
