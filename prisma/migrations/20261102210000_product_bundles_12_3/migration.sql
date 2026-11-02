-- Module 12.3: product bundles / kits. Idempotent (IF NOT EXISTS / DO blocks).
-- Extends the Module 2.3 Bundle model; OrderItem.bundleId (nullable FK, ON DELETE RESTRICT) already exists.

ALTER TABLE "Bundle" ADD COLUMN IF NOT EXISTS "needsAttention" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Bundle" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Bundle" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
DO $$ BEGIN
  ALTER TABLE "Bundle" ADD CONSTRAINT "Bundle_bundlePrice_positive_chk" CHECK ("bundlePrice" > 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS "Bundle_tenantId_needsAttention_idx" ON "Bundle"("tenantId", "needsAttention");

CREATE TABLE IF NOT EXISTS "BundleItem" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "bundleId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  CONSTRAINT "BundleItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BundleItem_quantity_chk" CHECK ("quantity" >= 1 AND "quantity" <= 1000)
);
DO $$ BEGIN
  ALTER TABLE "BundleItem" ADD CONSTRAINT "BundleItem_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BundleItem" ADD CONSTRAINT "BundleItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "BundleItem_bundleId_productId_key" ON "BundleItem"("bundleId", "productId");
CREATE INDEX IF NOT EXISTS "BundleItem_productId_idx" ON "BundleItem"("productId");
CREATE INDEX IF NOT EXISTS "BundleItem_tenantId_idx" ON "BundleItem"("tenantId");

CREATE TABLE IF NOT EXISTS "BundleCartItem" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "cartId" TEXT NOT NULL,
  "bundleId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BundleCartItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BundleCartItem_quantity_chk" CHECK ("quantity" >= 1 AND "quantity" <= 99)
);
DO $$ BEGIN
  ALTER TABLE "BundleCartItem" ADD CONSTRAINT "BundleCartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "BundleCartItem" ADD CONSTRAINT "BundleCartItem_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "BundleCartItem_cartId_bundleId_key" ON "BundleCartItem"("cartId", "bundleId");
CREATE INDEX IF NOT EXISTS "BundleCartItem_bundleId_idx" ON "BundleCartItem"("bundleId");

-- Bundle purchase snapshot on the constituent OrderItem rows (rows of one purchase share bundleId + bundleQuantity).
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "bundleQuantity" INTEGER;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "bundleUnitPrice" DECIMAL(10,2);
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "bundleName" TEXT;
CREATE INDEX IF NOT EXISTS "OrderItem_bundleId_idx" ON "OrderItem"("bundleId");

ALTER TABLE "BundleItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BundleItem" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "BundleItem";
CREATE POLICY tenant_isolation ON "BundleItem"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "BundleItem" TO app_user;

ALTER TABLE "BundleCartItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BundleCartItem" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "BundleCartItem";
CREATE POLICY tenant_isolation ON "BundleCartItem"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "BundleCartItem" TO app_user;
