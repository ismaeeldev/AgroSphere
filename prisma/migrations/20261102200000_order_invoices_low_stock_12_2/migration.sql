-- Module 12.2: order invoices (cached PDF + per-tenant numbering) and low-stock crossing events.

ALTER TABLE "Order" ADD COLUMN "invoiceGeneratedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "invoiceStaleAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "invoicePdfUrl" TEXT;
ALTER TABLE "Order" ADD COLUMN "invoiceContentHash" TEXT;
ALTER TABLE "Order" ADD COLUMN "invoiceNumber" INTEGER;
ALTER TABLE "Order" ADD CONSTRAINT "Order_invoiceNumber_positive_chk" CHECK ("invoiceNumber" IS NULL OR "invoiceNumber" >= 1);
CREATE UNIQUE INDEX "Order_tenantId_invoiceNumber_key" ON "Order"("tenantId", "invoiceNumber");

ALTER TABLE "Tenant" ADD COLUMN "lowStockEmailDigestEnabled" BOOLEAN NOT NULL DEFAULT false;

-- One row per tenant; allocation = INSERT .. ON CONFLICT DO UPDATE SET lastNumber = lastNumber + 1 (row lock).
CREATE TABLE "TenantInvoiceCounter" (
  "tenantId" TEXT NOT NULL,
  "lastNumber" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TenantInvoiceCounter_pkey" PRIMARY KEY ("tenantId"),
  CONSTRAINT "TenantInvoiceCounter_last_chk" CHECK ("lastNumber" >= 0)
);
ALTER TABLE "TenantInvoiceCounter" ADD CONSTRAINT "TenantInvoiceCounter_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A low-stock crossing. At most ONE open (resolvedAt IS NULL) event per product (partial unique
-- index) = the race-safe de-duplication; resolvedAt is set when stock rises back above threshold.
CREATE TABLE "LowStockEvent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "stockAtCrossing" INTEGER NOT NULL,
  "threshold" INTEGER NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "digestedAt" TIMESTAMP(3),
  CONSTRAINT "LowStockEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LowStockEvent_source_chk" CHECK ("source" IN ('order_confirmed','restock','order_restored'))
);
ALTER TABLE "LowStockEvent" ADD CONSTRAINT "LowStockEvent_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LowStockEvent" ADD CONSTRAINT "LowStockEvent_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "LowStockEvent_open_product_key" ON "LowStockEvent"("productId") WHERE "resolvedAt" IS NULL;
CREATE INDEX "LowStockEvent_tenantId_createdAt_idx" ON "LowStockEvent"("tenantId", "createdAt");

ALTER TABLE "TenantInvoiceCounter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TenantInvoiceCounter" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TenantInvoiceCounter"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE ON "TenantInvoiceCounter" TO app_user;

ALTER TABLE "LowStockEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LowStockEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "LowStockEvent"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "LowStockEvent" TO app_user;
