-- Demo store: one free diagnosis per signed-in customer. The unique pair is the atomic claim. Additive.
CREATE TABLE "DemoDiagnosisUse" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "diagnosisRequestId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DemoDiagnosisUse_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DemoDiagnosisUse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DemoDiagnosisUse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DemoDiagnosisUse_tenantId_userId_key" ON "DemoDiagnosisUse"("tenantId", "userId");
ALTER TABLE "DemoDiagnosisUse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DemoDiagnosisUse" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "DemoDiagnosisUse";
CREATE POLICY tenant_isolation ON "DemoDiagnosisUse"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "DemoDiagnosisUse" TO app_user;
