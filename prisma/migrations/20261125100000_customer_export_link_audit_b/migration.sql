-- Audit B-11 (SRS 2.2.3/5.15): per-customer data-export link created when a tenant is soft-deleted. Holds the generated archive so it survives the hard delete.
-- Platform-context RLS only (the public download route resolves the token without a tenant context). No FK to Tenant so the row outlives it; purged 30 days after expiry.
CREATE TABLE IF NOT EXISTS "CustomerExportLink" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "archive" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "downloadedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "cancelledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerExportLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerExportLink_status" CHECK ("status" IN ('pending','sent','failed','cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerExportLink_tokenHash_key" ON "CustomerExportLink"("tokenHash");
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerExportLink_tenant_customer_key" ON "CustomerExportLink"("tenantId","customerId");
CREATE INDEX IF NOT EXISTS "CustomerExportLink_status_idx" ON "CustomerExportLink"("status","expiresAt");
ALTER TABLE "CustomerExportLink" ENABLE ROW LEVEL SECURITY; ALTER TABLE "CustomerExportLink" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "CustomerExportLink";
CREATE POLICY platform_only ON "CustomerExportLink" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerExportLink" TO app_user;
