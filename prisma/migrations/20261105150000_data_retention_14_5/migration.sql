-- Module 14.5 (SRS 5.15.1): data retention sweep. Idempotent.
-- 1) DiagnosisRequest.imageUrl becomes nullable: anonymization removes the image reference (the row, disease and
--    confidence data stay for analytics). The identity link is removed by the existing userId=NULL + "erased-*"
--    anonymousId tombstone (diagnosis_request_identity_xor forbids both being NULL).
ALTER TABLE "DiagnosisRequest" ALTER COLUMN "imageUrl" DROP NOT NULL;

-- 2) Sweep-supporting indexes (the sweep filters purely by age).
CREATE INDEX IF NOT EXISTS "ChatMessage_createdAt_idx" ON "ChatMessage"("createdAt");
CREATE INDEX IF NOT EXISTS "ChatSession_tenantId_createdAt_idx" ON "ChatSession"("tenantId","createdAt");
CREATE INDEX IF NOT EXISTS "ImpersonationSession_startedAt_idx" ON "ImpersonationSession"("startedAt");

-- 3) Run log. One row per sweep; status 'running' is the cross-process lock (partial unique index = at most one).
CREATE TABLE IF NOT EXISTS "DataRetentionRun" (
  "id" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "status" TEXT NOT NULL DEFAULT 'running',
  "dryRun" BOOLEAN NOT NULL DEFAULT false,
  "trigger" TEXT NOT NULL DEFAULT 'cron',
  "results" JSONB NOT NULL DEFAULT '[]',
  CONSTRAINT "DataRetentionRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DataRetentionRun_status" CHECK ("status" IN ('running','success','partial_failure','failed','abandoned'))
);
CREATE INDEX IF NOT EXISTS "DataRetentionRun_startedAt_idx" ON "DataRetentionRun"("startedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "DataRetentionRun_one_running" ON "DataRetentionRun"((true)) WHERE "status" = 'running';

ALTER TABLE "DataRetentionRun" ENABLE ROW LEVEL SECURITY; ALTER TABLE "DataRetentionRun" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "DataRetentionRun";
CREATE POLICY platform_only ON "DataRetentionRun" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "DataRetentionRun" TO app_user;
