-- Module 13.1: Billing & Subscriptions. Plan / FeatureFlag / PlatformSettings are platform-only (no tenantId, NO RLS by design).
-- PlatformInvoice is tenant-RLS'd: a tenant may SELECT only its own rows; all writes go through withPlatformContext.

ALTER TABLE "Tenant" ADD COLUMN "lockedPriceMinor" INTEGER;
ALTER TABLE "Tenant" ADD COLUMN "stripeCustomerId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "stripeSubscriptionId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "billingAnniversary" TIMESTAMP(3);
CREATE UNIQUE INDEX "Tenant_stripeCustomerId_key" ON "Tenant"("stripeCustomerId");
CREATE UNIQUE INDEX "Tenant_stripeSubscriptionId_key" ON "Tenant"("stripeSubscriptionId");
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_lockedPriceMinor_nonneg" CHECK ("lockedPriceMinor" IS NULL OR "lockedPriceMinor" >= 0);

CREATE TABLE "Plan" (
  "id" TEXT NOT NULL,
  "tier" "PlanTier" NOT NULL,
  "listPrice" DECIMAL(10,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Plan_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Plan_listPrice_positive" CHECK ("listPrice" > 0)
);
CREATE UNIQUE INDEX "Plan_tier_key" ON "Plan"("tier");

CREATE TABLE "FeatureFlag" (
  "id" TEXT NOT NULL,
  "tier" "PlanTier" NOT NULL,
  "featureKey" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL,
  "numericLimit" INTEGER,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeatureFlag_numericLimit_nonneg" CHECK ("numericLimit" IS NULL OR "numericLimit" >= 0)
);
CREATE UNIQUE INDEX "FeatureFlag_tier_featureKey_key" ON "FeatureFlag"("tier","featureKey");

CREATE TABLE "PlatformSettings" (
  "id" TEXT NOT NULL DEFAULT 'singleton',
  "billingGracePeriodDays" INTEGER NOT NULL DEFAULT 7,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformSettings_singleton" CHECK ("id" = 'singleton'),
  CONSTRAINT "PlatformSettings_grace_range" CHECK ("billingGracePeriodDays" BETWEEN 1 AND 90)
);

CREATE TABLE "PlatformInvoice" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "stripeInvoiceId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "amountDueMinor" INTEGER NOT NULL,
  "amountPaidMinor" INTEGER NOT NULL DEFAULT 0,
  "expectedAmountMinor" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'usd',
  "periodStart" TIMESTAMP(3),
  "periodEnd" TIMESTAMP(3),
  "firstPaymentFailedAt" TIMESTAMP(3),
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lastDunningReminderOn" TEXT,
  "paidAt" TIMESTAMP(3),
  "lastEventAt" TIMESTAMP(3) NOT NULL,
  "suspendedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformInvoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformInvoice_amounts_nonneg" CHECK ("amountDueMinor" >= 0 AND "amountPaidMinor" >= 0)
);
CREATE UNIQUE INDEX "PlatformInvoice_stripeInvoiceId_key" ON "PlatformInvoice"("stripeInvoiceId");
CREATE INDEX "PlatformInvoice_tenantId_status_idx" ON "PlatformInvoice"("tenantId","status");
ALTER TABLE "PlatformInvoice" ADD CONSTRAINT "PlatformInvoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PlatformInvoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformInvoice" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_invoice_tenant_read ON "PlatformInvoice" FOR SELECT
  USING ("tenantId" = current_setting('app.tenant_id', true));
CREATE POLICY platform_invoice_platform_all ON "PlatformInvoice" FOR ALL
  USING (current_setting('app.is_platform_context', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_context', true) = 'true');

GRANT SELECT, INSERT, UPDATE ON "Plan" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "FeatureFlag" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "PlatformSettings" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "PlatformInvoice" TO app_user;

-- Seeds: Plan prices and every cell of SRS 2.3.1a (booleans by introducing tier; numeric rows: staff-seats cap includes the owner, storage in GB).
INSERT INTO "Plan" ("id","tier","listPrice","updatedAt") VALUES
  ('plan_startup','startup',25.00,CURRENT_TIMESTAMP),('plan_standard','standard',50.00,CURRENT_TIMESTAMP),('plan_business','business',100.00,CURRENT_TIMESTAMP);
INSERT INTO "PlatformSettings" ("id","billingGracePeriodDays","updatedAt") VALUES ('singleton',7,CURRENT_TIMESTAMP);

INSERT INTO "FeatureFlag" ("id","tier","featureKey","enabled","numericLimit","updatedAt")
SELECT 'ff_' || t.tier || '_' || f.k, t.tier::"PlanTier", f.k,
       (CASE f.intro WHEN 'startup' THEN true WHEN 'standard' THEN t.tier IN ('standard','business') ELSE t.tier = 'business' END),
       NULL, CURRENT_TIMESTAMP
FROM (VALUES ('startup'),('standard'),('business')) AS t(tier),
     (VALUES
       ('storefront','startup'),('product-category-mgmt','startup'),('order-mgmt','startup'),('finance-basic','startup'),
       ('bulk-ops','startup'),('field-mapping','startup'),
       ('finance-full','standard'),('discounts','standard'),('growth-utilities','standard'),('field-officers','standard'),
       ('staff-audit-log','standard'),('custom-domain','standard'),
       ('ai-chatbot','business'),('image-diagnosis','business'),('advanced-analytics','business'),('tenant-api','business')
     ) AS f(k,intro);

INSERT INTO "FeatureFlag" ("id","tier","featureKey","enabled","numericLimit","updatedAt") VALUES
  ('ff_startup_staff-seats','startup','staff-seats',true,3,CURRENT_TIMESTAMP),
  ('ff_standard_staff-seats','standard','staff-seats',true,6,CURRENT_TIMESTAMP),
  ('ff_business_staff-seats','business','staff-seats',true,NULL,CURRENT_TIMESTAMP),
  ('ff_startup_storage-gb','startup','storage-gb',true,2,CURRENT_TIMESTAMP),
  ('ff_standard_storage-gb','standard','storage-gb',true,10,CURRENT_TIMESTAMP),
  ('ff_business_storage-gb','business','storage-gb',true,50,CURRENT_TIMESTAMP),
  ('ff_startup_ai-chat-messages','startup','ai-chat-messages',false,NULL,CURRENT_TIMESTAMP),
  ('ff_standard_ai-chat-messages','standard','ai-chat-messages',false,NULL,CURRENT_TIMESTAMP),
  ('ff_business_ai-chat-messages','business','ai-chat-messages',true,NULL,CURRENT_TIMESTAMP),
  ('ff_startup_ai-diagnoses','startup','ai-diagnoses',false,NULL,CURRENT_TIMESTAMP),
  ('ff_standard_ai-diagnoses','standard','ai-diagnoses',false,NULL,CURRENT_TIMESTAMP),
  ('ff_business_ai-diagnoses','business','ai-diagnoses',true,NULL,CURRENT_TIMESTAMP);

-- Locked-price trigger: whenever priceLockedAt is set/changed without an explicit lockedPriceMinor change, lock the price
-- (customPriceOverride if set, else the plan's CURRENT list price). Covers the approve / admin plan-edit paths unmodified.
CREATE OR REPLACE FUNCTION tenant_sync_locked_price() RETURNS trigger AS $$
BEGIN
  IF NEW."priceLockedAt" IS NOT NULL AND (
       (TG_OP = 'INSERT' AND NEW."lockedPriceMinor" IS NULL)
       OR (TG_OP = 'UPDATE' AND NEW."priceLockedAt" IS DISTINCT FROM OLD."priceLockedAt"
           AND NEW."lockedPriceMinor" IS NOT DISTINCT FROM OLD."lockedPriceMinor")
     ) THEN
    NEW."lockedPriceMinor" := COALESCE(
      (NEW."customPriceOverride" * 100)::int,
      (SELECT (p."listPrice" * 100)::int FROM "Plan" p WHERE p."tier" = NEW."plan"));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
CREATE TRIGGER tenant_locked_price_sync BEFORE INSERT OR UPDATE OF "priceLockedAt" ON "Tenant"
  FOR EACH ROW EXECUTE FUNCTION tenant_sync_locked_price();

UPDATE "Tenant" t SET "lockedPriceMinor" = COALESCE((t."customPriceOverride" * 100)::int, (SELECT (p."listPrice" * 100)::int FROM "Plan" p WHERE p."tier" = t."plan"))
  WHERE t."priceLockedAt" IS NOT NULL AND t."lockedPriceMinor" IS NULL;
UPDATE "Tenant" SET "billingAnniversary" = COALESCE("priceLockedAt","createdAt") WHERE "billingAnniversary" IS NULL AND "status" IN ('active','suspended');

-- Seat cap now follows the editable matrix (immediate effect): the plan-change trigger reads FeatureFlag, and editing
-- the staff-seats row re-mirrors the cap on that tier's tenants. Lowering a cap never removes existing staff (enforcement is "no NEW seats").
CREATE OR REPLACE FUNCTION tenant_sync_staff_seat_cap() RETURNS trigger AS $$
DECLARE v_found boolean; v_limit int;
BEGIN
  SELECT true, f."numericLimit" INTO v_found, v_limit FROM "FeatureFlag" f WHERE f."tier" = NEW."plan" AND f."featureKey" = 'staff-seats';
  IF v_found THEN NEW."staffSeatCap" := v_limit;
  ELSE NEW."staffSeatCap" := CASE NEW."plan" WHEN 'startup' THEN 3 WHEN 'standard' THEN 6 ELSE NULL END;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION feature_flag_sync_seat_cap() RETURNS trigger AS $$
BEGIN
  IF NEW."featureKey" = 'staff-seats' THEN
    UPDATE "Tenant" SET "staffSeatCap" = NEW."numericLimit" WHERE "plan" = NEW."tier";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
CREATE TRIGGER feature_flag_seat_cap_sync AFTER INSERT OR UPDATE OF "numericLimit" ON "FeatureFlag"
  FOR EACH ROW EXECUTE FUNCTION feature_flag_sync_seat_cap();
