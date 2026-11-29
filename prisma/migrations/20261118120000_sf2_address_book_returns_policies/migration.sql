-- SF2 (requirements added by decision): customer address book, return/refund requests, tenant shipping and policy settings, customer tax id on orders.
-- Additive only. New tenant tables get FORCE RLS with the standard tenant_isolation policy + app_user grants.

ALTER TABLE "Tenant" ADD COLUMN "deliveryLeadTime" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "minimumOrderAmount" DECIMAL(10,2);
ALTER TABLE "Tenant" ADD COLUMN "shippingPolicy" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "returnsPolicy" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "returnWindowDays" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN "taxId" TEXT;
ALTER TABLE "Order" ADD COLUMN "customerTaxId" TEXT;

CREATE TABLE "CustomerAddress" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "label" TEXT NOT NULL DEFAULT '',
  "fullName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "line1" TEXT NOT NULL,
  "line2" TEXT NOT NULL DEFAULT '',
  "city" TEXT NOT NULL,
  "region" TEXT NOT NULL DEFAULT '',
  "postalCode" TEXT NOT NULL DEFAULT '',
  "country" TEXT NOT NULL,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerAddress_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerAddress_tenantId_customerId_idx" ON "CustomerAddress"("tenantId", "customerId");
-- at most one default address per customer
CREATE UNIQUE INDEX "CustomerAddress_one_default_idx" ON "CustomerAddress"("customerId") WHERE "isDefault";
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "ReturnRequestStatus" AS ENUM ('new', 'approved', 'rejected', 'refunded');
CREATE TABLE "ReturnRequest" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "status" "ReturnRequestStatus" NOT NULL DEFAULT 'new',
  "staffNote" TEXT NOT NULL DEFAULT '',
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReturnRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReturnRequest_tenantId_status_createdAt_idx" ON "ReturnRequest"("tenantId", "status", "createdAt" DESC);
CREATE INDEX "ReturnRequest_orderId_idx" ON "ReturnRequest"("orderId");
-- one OPEN request per order (a new one is possible after the earlier one was rejected)
CREATE UNIQUE INDEX "ReturnRequest_one_open_per_order_idx" ON "ReturnRequest"("orderId") WHERE "status" IN ('new', 'approved');
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerAddress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerAddress" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "CustomerAddress";
CREATE POLICY tenant_isolation ON "CustomerAddress"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerAddress" TO app_user;

ALTER TABLE "ReturnRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReturnRequest" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "ReturnRequest";
CREATE POLICY tenant_isolation ON "ReturnRequest"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "ReturnRequest" TO app_user;
