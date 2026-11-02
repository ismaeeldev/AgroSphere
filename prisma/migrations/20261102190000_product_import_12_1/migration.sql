-- Module 12.1: bulk product CSV import (jobs + per-row records).
CREATE TYPE "ProductImportStatus" AS ENUM ('uploaded', 'queued', 'processing', 'completed', 'failed');
CREATE TYPE "ProductImportRowStatus" AS ENUM ('pending', 'imported', 'failed');

CREATE TABLE "ProductImportJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdById" TEXT,
    "fileName" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "fileHash" TEXT NOT NULL,
    "headers" JSONB NOT NULL,
    "mapping" JSONB,
    "status" "ProductImportStatus" NOT NULL DEFAULT 'uploaded',
    "totalRows" INTEGER NOT NULL,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "failureCode" TEXT,
    "failureMessage" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "queuedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductImportJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductImportRow" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "cells" JSONB NOT NULL,
    "rowHash" TEXT NOT NULL,
    "status" "ProductImportRowStatus" NOT NULL DEFAULT 'pending',
    "failureCode" TEXT,
    "failureReason" TEXT,
    "productId" TEXT,
    "processedAt" TIMESTAMP(3),
    CONSTRAINT "ProductImportRow_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductImportJob_tenantId_createdAt_idx" ON "ProductImportJob"("tenantId", "createdAt");
CREATE INDEX "ProductImportJob_status_heartbeatAt_idx" ON "ProductImportJob"("status", "heartbeatAt");
CREATE UNIQUE INDEX "ProductImportRow_jobId_rowNumber_key" ON "ProductImportRow"("jobId", "rowNumber");
CREATE INDEX "ProductImportRow_jobId_status_rowNumber_idx" ON "ProductImportRow"("jobId", "status", "rowNumber");
CREATE INDEX "ProductImportRow_tenantId_idx" ON "ProductImportRow"("tenantId");

ALTER TABLE "ProductImportJob" ADD CONSTRAINT "ProductImportJob_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductImportRow" ADD CONSTRAINT "ProductImportRow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProductImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductImportRow" ADD CONSTRAINT "ProductImportRow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductImportRow" ADD CONSTRAINT "ProductImportRow_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Per-tenant concurrency of exactly one running import, enforced by the database itself.
CREATE UNIQUE INDEX "ProductImportJob_one_active_per_tenant" ON "ProductImportJob"("tenantId") WHERE "status" IN ('queued', 'processing');

ALTER TABLE "ProductImportJob" ADD CONSTRAINT "ProductImportJob_counts_chk" CHECK (
  "totalRows" >= 0 AND "processedCount" >= 0 AND "importedCount" >= 0 AND "failedCount" >= 0
  AND "processedCount" <= "totalRows" AND "importedCount" + "failedCount" = "processedCount");
ALTER TABLE "ProductImportJob" ADD CONSTRAINT "ProductImportJob_failed_has_code_chk" CHECK ("status" <> 'failed' OR "failureCode" IS NOT NULL);
ALTER TABLE "ProductImportRow" ADD CONSTRAINT "ProductImportRow_failed_has_reason_chk" CHECK ("status" <> 'failed' OR ("failureCode" IS NOT NULL AND "failureReason" IS NOT NULL));
ALTER TABLE "ProductImportRow" ADD CONSTRAINT "ProductImportRow_rownumber_chk" CHECK ("rowNumber" >= 1);

ALTER TABLE "ProductImportJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductImportJob" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ProductImportJob"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "ProductImportJob" TO app_user;

ALTER TABLE "ProductImportRow" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductImportRow" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ProductImportRow"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "ProductImportRow" TO app_user;
