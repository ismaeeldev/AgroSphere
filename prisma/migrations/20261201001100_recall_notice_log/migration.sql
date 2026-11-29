-- F-1318/F-1733: record which customers were sent a recall notice for which lot, and when (no addresses stored: the customer id is enough). Additive.
CREATE TABLE "RecallNoticeLog" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "lot" TEXT NOT NULL,
  "customerId" TEXT,
  "ok" BOOLEAN NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecallNoticeLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RecallNoticeLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RecallNoticeLog_tenantId_lot_idx" ON "RecallNoticeLog"("tenantId", "lot");
ALTER TABLE "RecallNoticeLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RecallNoticeLog" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "RecallNoticeLog";
CREATE POLICY tenant_isolation ON "RecallNoticeLog"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT ON "RecallNoticeLog" TO app_user;
