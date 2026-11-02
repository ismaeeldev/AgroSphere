-- Module 6.6: Finance & Revenue + Discounts & Coupons (SRS 3.5.3 / 3.5.4)
--
-- Hand-written (shadow-DB blocker workaround, see PROJECT-STATE.md): applied via
-- `prisma db execute --file`, then `prisma migrate resolve --applied`, then `prisma generate`.

-- ---------------------------------------------------------------------------------------------
-- Order: dispute/chargeback fields read by /dashboard/finance's Dispute/Chargeback log.
-- CROSS-MODULE FIELD-SHAPE DEPENDENCY — Module 8.5 must populate exactly these four columns.
-- ---------------------------------------------------------------------------------------------
CREATE TYPE "DisputeOutcome" AS ENUM ('won', 'lost');

ALTER TABLE "Order" ADD COLUMN "disputeReason" TEXT;
ALTER TABLE "Order" ADD COLUMN "disputeEvidenceDueBy" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "disputeAmount" DECIMAL(10,2);
ALTER TABLE "Order" ADD COLUMN "disputeOutcome" "DisputeOutcome";

-- ---------------------------------------------------------------------------------------------
-- Discount
-- ---------------------------------------------------------------------------------------------
CREATE TYPE "DiscountType" AS ENUM ('percentage', 'fixed');
CREATE TYPE "DiscountScope" AS ENUM ('store_wide', 'products', 'categories');

CREATE TABLE "Discount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "DiscountType" NOT NULL,
    "value" DECIMAL(10,2) NOT NULL,
    "usageLimitGlobal" INTEGER,
    "usageLimitPerCustomer" INTEGER DEFAULT 1,
    "minimumOrderValue" DECIMAL(10,2),
    "scope" "DiscountScope" NOT NULL DEFAULT 'store_wide',
    "scopeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "startDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "redemptionsUsed" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Discount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Discount_tenantId_idx" ON "Discount"("tenantId");

ALTER TABLE "Discount" ADD CONSTRAINT "Discount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Case-insensitive per-tenant code uniqueness — the SAME functional-index pattern and the SAME
-- database-default-collation scope decision as 6.3's category_tenant_name_lower_idx. Codes are
-- also auto-uppercased on save by the API; this index is the real guarantee regardless.
CREATE UNIQUE INDEX discount_tenant_code_lower_idx ON "Discount" ("tenantId", lower("code"));

-- Database-level backstops for the API's own validation.
ALTER TABLE "Discount" ADD CONSTRAINT "Discount_value_valid"
  CHECK ("value" > 0 AND ("type" <> 'percentage' OR "value" <= 100));
ALTER TABLE "Discount" ADD CONSTRAINT "Discount_redemptionsUsed_nonneg" CHECK ("redemptionsUsed" >= 0);
ALTER TABLE "Discount" ADD CONSTRAINT "Discount_usageLimits_positive"
  CHECK (("usageLimitGlobal" IS NULL OR "usageLimitGlobal" >= 1)
     AND ("usageLimitPerCustomer" IS NULL OR "usageLimitPerCustomer" >= 1));
ALTER TABLE "Discount" ADD CONSTRAINT "Discount_minimumOrderValue_nonneg"
  CHECK ("minimumOrderValue" IS NULL OR "minimumOrderValue" >= 0);
ALTER TABLE "Discount" ADD CONSTRAINT "Discount_dates_ordered"
  CHECK ("startDate" IS NULL OR "expiryDate" IS NULL OR "startDate" < "expiryDate");
ALTER TABLE "Discount" ADD CONSTRAINT "Discount_code_nonblank" CHECK (char_length(btrim("code")) BETWEEN 1 AND 40);

-- RLS: direct tenantId template (same as Product/Order), explicit WITH CHECK + FORCE RLS.
ALTER TABLE "Discount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Discount" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Discount"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "Discount" TO app_user;

-- ---------------------------------------------------------------------------------------------
-- DiscountRedemption — write-once; never deleted/decremented by cancellation or refund.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "DiscountRedemption" (
    "id" TEXT NOT NULL,
    "discountId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "redeemedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscountRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DiscountRedemption_discountId_orderId_key" ON "DiscountRedemption"("discountId", "orderId");
CREATE INDEX "DiscountRedemption_discountId_customerId_idx" ON "DiscountRedemption"("discountId", "customerId");
CREATE INDEX "DiscountRedemption_customerId_idx" ON "DiscountRedemption"("customerId");
CREATE INDEX "DiscountRedemption_orderId_idx" ON "DiscountRedemption"("orderId");

ALTER TABLE "DiscountRedemption" ADD CONSTRAINT "DiscountRedemption_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DiscountRedemption" ADD CONSTRAINT "DiscountRedemption_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DiscountRedemption" ADD CONSTRAINT "DiscountRedemption_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS: JOIN-BASED template through the parent Discount (no tenantId column of its own).
ALTER TABLE "DiscountRedemption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiscountRedemption" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DiscountRedemption"
  USING (EXISTS (
    SELECT 1 FROM "Discount" WHERE "Discount".id = "DiscountRedemption"."discountId"
      AND "Discount"."tenantId" = current_setting('app.tenant_id', true)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "Discount" WHERE "Discount".id = "DiscountRedemption"."discountId"
      AND "Discount"."tenantId" = current_setting('app.tenant_id', true)
  ));

GRANT SELECT, INSERT, UPDATE, DELETE ON "DiscountRedemption" TO app_user;
