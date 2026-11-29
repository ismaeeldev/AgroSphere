-- Module 14.3: synthetic check state, incident log, cost-anomaly review columns, synthetic-traffic tags. Idempotent.
CREATE TABLE IF NOT EXISTS "SyntheticCheckStatus" (
  "checkType" TEXT NOT NULL,
  "lastResult" TEXT,
  "consecutiveFails" INTEGER NOT NULL DEFAULT 0,
  "lastCheckedAt" TIMESTAMP(3),
  "lastLatencyMs" INTEGER,
  "lastDetail" TEXT,
  "lastPassedAt" TIMESTAMP(3),
  "lastAlertedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SyntheticCheckStatus_pkey" PRIMARY KEY ("checkType"),
  CONSTRAINT "SyntheticCheckStatus_type" CHECK ("checkType" IN ('checkout','chat','diagnose')),
  CONSTRAINT "SyntheticCheckStatus_result" CHECK ("lastResult" IS NULL OR "lastResult" IN ('pass','fail')),
  CONSTRAINT "SyntheticCheckStatus_fails" CHECK ("consecutiveFails" >= 0)
);

CREATE TABLE IF NOT EXISTS "Incident" (
  "id" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "source" TEXT NOT NULL DEFAULT 'manual',
  "checkType" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "postmortemUrl" TEXT,
  "tenantsNotifiedAt" TIMESTAMP(3),
  "createdById" TEXT,
  "createdByName" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Incident_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Incident_severity" CHECK ("severity" IN ('sev1','sev2','sev3')),
  CONSTRAINT "Incident_status" CHECK ("status" IN ('open','monitoring','resolved')),
  CONSTRAINT "Incident_source" CHECK ("source" IN ('manual','synthetic')),
  CONSTRAINT "Incident_title_len" CHECK (char_length("title") BETWEEN 1 AND 200)
);
CREATE INDEX IF NOT EXISTS "Incident_startedAt_idx" ON "Incident"("startedAt");
CREATE INDEX IF NOT EXISTS "Incident_status_severity_idx" ON "Incident"("status","severity");
-- at most ONE unresolved synthetic incident per check type (a re-fail while open must not open a duplicate)
CREATE UNIQUE INDEX IF NOT EXISTS "Incident_open_synthetic_uniq" ON "Incident"("checkType") WHERE "source" = 'synthetic' AND "status" <> 'resolved';

ALTER TABLE "SyntheticCheckStatus" ENABLE ROW LEVEL SECURITY; ALTER TABLE "SyntheticCheckStatus" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "SyntheticCheckStatus";
CREATE POLICY platform_only ON "SyntheticCheckStatus" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
ALTER TABLE "Incident" ENABLE ROW LEVEL SECURITY; ALTER TABLE "Incident" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "Incident";
CREATE POLICY platform_only ON "Incident" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "SyntheticCheckStatus" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Incident" TO app_user;

-- Module 11.4 retro-patch: queryable alert baseline + review state on the existing AiSpendDaily alert row (no second detection job).
ALTER TABLE "AiSpendDaily" ADD COLUMN IF NOT EXISTS "alertBaseline" DECIMAL(14,6);
ALTER TABLE "AiSpendDaily" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3);
ALTER TABLE "AiSpendDaily" ADD COLUMN IF NOT EXISTS "reviewedById" TEXT;
CREATE INDEX IF NOT EXISTS "AiSpendDaily_alerted_idx" ON "AiSpendDaily"("alertedAt") WHERE "alertedAt" IS NOT NULL;

-- Synthetic-traffic tags (excluded from displayed AI-cost aggregates, never from the real spend-cap counter).
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "isSyntheticCheck" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DiagnosisRequest" ADD COLUMN IF NOT EXISTS "isSyntheticCheck" BOOLEAN NOT NULL DEFAULT false;
