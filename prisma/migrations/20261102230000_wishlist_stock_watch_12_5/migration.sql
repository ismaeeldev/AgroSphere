-- Module 12.5: Wishlist + StockWatch (replaces BackInStockRequest) + Cart.abandonedReminderSentAt. Idempotent.
-- tenantId is added to both new tables (denormalised) so they get the standard tenant_isolation RLS policy.

CREATE TABLE IF NOT EXISTS "Wishlist" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Wishlist_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "StockWatch" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notifiedAt" TIMESTAMP(3),
  CONSTRAINT "StockWatch_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN ALTER TABLE "Wishlist" ADD CONSTRAINT "Wishlist_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Wishlist" ADD CONSTRAINT "Wishlist_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Wishlist" ADD CONSTRAINT "Wishlist_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "StockWatch" ADD CONSTRAINT "StockWatch_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "StockWatch" ADD CONSTRAINT "StockWatch_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "StockWatch" ADD CONSTRAINT "StockWatch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "Wishlist_customerId_productId_key" ON "Wishlist"("customerId", "productId");
CREATE INDEX IF NOT EXISTS "Wishlist_tenantId_idx" ON "Wishlist"("tenantId");
CREATE INDEX IF NOT EXISTS "Wishlist_customerId_createdAt_id_idx" ON "Wishlist"("customerId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Wishlist_productId_idx" ON "Wishlist"("productId");
CREATE UNIQUE INDEX IF NOT EXISTS "StockWatch_customerId_productId_key" ON "StockWatch"("customerId", "productId");
CREATE INDEX IF NOT EXISTS "StockWatch_tenantId_notifiedAt_idx" ON "StockWatch"("tenantId", "notifiedAt");
CREATE INDEX IF NOT EXISTS "StockWatch_productId_notifiedAt_idx" ON "StockWatch"("productId", "notifiedAt");

ALTER TABLE "Cart" ADD COLUMN IF NOT EXISTS "abandonedReminderSentAt" TIMESTAMP(3);

-- Supersession of Module 7.3's BackInStockRequest: rows WITH a customerId become StockWatch rows
-- (createdAt = requestedAt, notifiedAt NULL). Guest-email-only rows (customerId IS NULL) are
-- intentionally NOT migrated: no notification was ever sent under the stub and there is no account to attach.
DO $$ BEGIN
  IF to_regclass('"BackInStockRequest"') IS NOT NULL THEN
    INSERT INTO "StockWatch" ("id", "tenantId", "customerId", "productId", "createdAt", "notifiedAt")
    SELECT 'sw_' || "id", "tenantId", "customerId", "productId", "requestedAt", NULL
    FROM "BackInStockRequest" WHERE "customerId" IS NOT NULL
    ON CONFLICT ("customerId", "productId") DO NOTHING;
    DROP TABLE "BackInStockRequest";
  END IF;
END $$;

ALTER TABLE "Wishlist" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Wishlist" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "Wishlist";
CREATE POLICY tenant_isolation ON "Wishlist"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "Wishlist" TO app_user;

ALTER TABLE "StockWatch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockWatch" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "StockWatch";
CREATE POLICY tenant_isolation ON "StockWatch"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "StockWatch" TO app_user;
