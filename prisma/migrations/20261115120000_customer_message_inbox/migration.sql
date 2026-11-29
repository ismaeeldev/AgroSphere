-- Flow audit 16.2: staff-facing inbox for storefront contact-form messages (previously a mailto to the store support email).
-- Tenant-keyed table with the standard tenant_isolation RLS policy (same shape as Wishlist / StockWatch, Module 12.5).
CREATE TYPE "CustomerMessageStatus" AS ENUM ('open', 'resolved');

CREATE TABLE "CustomerMessage" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "status" "CustomerMessageStatus" NOT NULL DEFAULT 'open',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "resolvedBy" TEXT,
  CONSTRAINT "CustomerMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerMessage_tenantId_status_createdAt_idx" ON "CustomerMessage"("tenantId", "status", "createdAt");
CREATE INDEX "CustomerMessage_customerId_idx" ON "CustomerMessage"("customerId");

ALTER TABLE "CustomerMessage" ADD CONSTRAINT "CustomerMessage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerMessage" ADD CONSTRAINT "CustomerMessage_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerMessage" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "CustomerMessage";
CREATE POLICY tenant_isolation ON "CustomerMessage"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerMessage" TO app_user;
