-- AI BYOK foundation (docs/AI-BYOK-MASTER-PROMPT.md section 7). Additive only. No existing row is modified
-- (TenantDocument.embeddingModel is a nullable column: NULL = legacy, treated as the current model).
ALTER TABLE "TenantDocument" ADD COLUMN IF NOT EXISTS "embeddingModel" TEXT;

CREATE TABLE IF NOT EXISTS "TenantAiKey" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "provider" TEXT NOT NULL, "ciphertext" TEXT NOT NULL, "keyVersion" INTEGER NOT NULL,
  "last4" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'valid', "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "validatedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TenantAiKey_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TenantAiKey_provider_chk" CHECK ("provider" IN ('openai','anthropic','kindwise')),
  CONSTRAINT "TenantAiKey_status_chk" CHECK ("status" IN ('valid','invalid','out_of_credit'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "TenantAiKey_tenantId_provider_key" ON "TenantAiKey"("tenantId","provider");
CREATE INDEX IF NOT EXISTS "TenantAiKey_tenantId_idx" ON "TenantAiKey"("tenantId");

CREATE TABLE IF NOT EXISTS "TenantAiSettings" (
  "tenantId" TEXT NOT NULL, "chatModel" TEXT, "fallbackEnabled" BOOLEAN NOT NULL DEFAULT false, "fallbackAcknowledgedAt" TIMESTAMP(3),
  "dailyMessages" INTEGER, "monthlyMessages" INTEGER, "dailySpendMicro" BIGINT, "monthlySpendMicro" BIGINT,
  "maxOutputTokens" INTEGER NOT NULL DEFAULT 1000, "perVisitorPerHour" INTEGER, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TenantAiSettings_pkey" PRIMARY KEY ("tenantId"),
  CONSTRAINT "TenantAiSettings_ranges_chk" CHECK ("maxOutputTokens" BETWEEN 100 AND 4000
    AND ("dailyMessages" IS NULL OR "dailyMessages" >= 0) AND ("monthlyMessages" IS NULL OR "monthlyMessages" >= 0)
    AND ("dailySpendMicro" IS NULL OR "dailySpendMicro" >= 0) AND ("monthlySpendMicro" IS NULL OR "monthlySpendMicro" >= 0)
    AND ("perVisitorPerHour" IS NULL OR "perVisitorPerHour" >= 1))
);

CREATE TABLE IF NOT EXISTS "AiUsageEvent" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "messageId" TEXT, "feature" TEXT NOT NULL, "provider" TEXT NOT NULL, "model" TEXT NOT NULL,
  "inputTokens" INTEGER, "outputTokens" INTEGER, "cachedTokens" INTEGER, "keySource" TEXT NOT NULL,
  "priceInMicroPerM" INTEGER, "priceOutMicroPerM" INTEGER, "costMicro" INTEGER, "reservedMicro" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL, "units" INTEGER, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "reconciledAt" TIMESTAMP(3),
  CONSTRAINT "AiUsageEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiUsageEvent_status_chk" CHECK ("status" IN ('ok','failed','unmeasured')),
  CONSTRAINT "AiUsageEvent_feature_chk" CHECK ("feature" IN ('chat','embedding','rerank','rewrite','tools','diagnosis')),
  CONSTRAINT "AiUsageEvent_source_chk" CHECK ("keySource" IN ('tenant','trial','demo','platform_legacy'))
);
CREATE INDEX IF NOT EXISTS "AiUsageEvent_tenantId_createdAt_idx" ON "AiUsageEvent"("tenantId","createdAt");
CREATE INDEX IF NOT EXISTS "AiUsageEvent_status_createdAt_idx" ON "AiUsageEvent"("status","createdAt");

CREATE TABLE IF NOT EXISTS "AiUsageMonthly" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "month" TEXT NOT NULL, "feature" TEXT NOT NULL, "provider" TEXT NOT NULL, "keySource" TEXT NOT NULL,
  "calls" INTEGER NOT NULL DEFAULT 0, "inputTokens" BIGINT NOT NULL DEFAULT 0, "outputTokens" BIGINT NOT NULL DEFAULT 0,
  "costMicro" BIGINT NOT NULL DEFAULT 0, "unmeasured" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "AiUsageMonthly_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AiUsageMonthly_key" ON "AiUsageMonthly"("tenantId","month","feature","provider","keySource");

CREATE TABLE IF NOT EXISTS "AiWarningState" (
  "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "kind" TEXT NOT NULL, "period" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiWarningState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AiWarningState_tenantId_kind_period_key" ON "AiWarningState"("tenantId","kind","period");

CREATE TABLE IF NOT EXISTS "TenantAiTrialUsage" (
  "tenantId" TEXT NOT NULL, "diagnosesUsed" INTEGER NOT NULL DEFAULT 0, "embeddingTokensUsed" BIGINT NOT NULL DEFAULT 0, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TenantAiTrialUsage_pkey" PRIMARY KEY ("tenantId")
);

CREATE TABLE IF NOT EXISTS "PlatformAiTrialSettings" (
  "id" TEXT NOT NULL DEFAULT 'default', "weeklyMessages" INTEGER NOT NULL DEFAULT 50, "lifetimeDiagnoses" INTEGER NOT NULL DEFAULT 3,
  "embeddingBudget" INTEGER NOT NULL DEFAULT 100000, "maxOutputTokens" INTEGER NOT NULL DEFAULT 400, "maxToolIterations" INTEGER NOT NULL DEFAULT 3,
  "globalDailyCeiling" INTEGER NOT NULL DEFAULT 500, "kindwiseReserve" INTEGER NOT NULL DEFAULT 20, "killSwitch" BOOLEAN NOT NULL DEFAULT false,
  "transitionAt" TIMESTAMP(3), "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedBy" TEXT,
  CONSTRAINT "PlatformAiTrialSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformAiTrialSettings_ranges_chk" CHECK ("weeklyMessages" BETWEEN 0 AND 500 AND "lifetimeDiagnoses" BETWEEN 0 AND 20
    AND "embeddingBudget" BETWEEN 0 AND 2000000 AND "maxOutputTokens" BETWEEN 100 AND 1000 AND "maxToolIterations" BETWEEN 1 AND 5
    AND "globalDailyCeiling" BETWEEN 0 AND 100000 AND "kindwiseReserve" BETWEEN 0 AND 100)
);
INSERT INTO "PlatformAiTrialSettings" ("id") VALUES ('default') ON CONFLICT DO NOTHING;

-- RLS. Key and settings rows: tenant context ONLY (Super Admin never reads them). Ledger/usage/warning/trial-usage rows: tenant
-- context OR platform context (R-37: Super Admin usage view and the platform jobs). Platform settings: writes in platform context
-- only; a SELECT-only policy lets the tenant-facing key resolver read the (non-secret) trial limits.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['TenantAiKey','TenantAiSettings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId" = current_setting(''app.tenant_id'', true)) WITH CHECK ("tenantId" = current_setting(''app.tenant_id'', true))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['AiUsageEvent','AiUsageMonthly','AiWarningState','TenantAiTrialUsage'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_or_platform ON %I', t);
    EXECUTE format('CREATE POLICY tenant_or_platform ON %I USING ("tenantId" = current_setting(''app.tenant_id'', true) OR current_setting(''app.is_platform_context'', true) = ''true'') WITH CHECK ("tenantId" = current_setting(''app.tenant_id'', true) OR current_setting(''app.is_platform_context'', true) = ''true'')', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
ALTER TABLE "PlatformAiTrialSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformAiTrialSettings" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_write ON "PlatformAiTrialSettings";
CREATE POLICY platform_write ON "PlatformAiTrialSettings" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
DROP POLICY IF EXISTS resolver_read ON "PlatformAiTrialSettings";
CREATE POLICY resolver_read ON "PlatformAiTrialSettings" FOR SELECT USING (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON "PlatformAiTrialSettings" TO app_user;
