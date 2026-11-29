-- Demo store: 10 chat messages per signed-in customer. The unique pair + one upsert statement is the atomic claim. Additive.
CREATE TABLE "DemoChatUse" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "used" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DemoChatUse_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DemoChatUse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DemoChatUse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "DemoChatUse_tenantId_userId_key" ON "DemoChatUse"("tenantId", "userId");
ALTER TABLE "DemoChatUse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DemoChatUse" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "DemoChatUse";
CREATE POLICY tenant_isolation ON "DemoChatUse"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "DemoChatUse" TO app_user;
