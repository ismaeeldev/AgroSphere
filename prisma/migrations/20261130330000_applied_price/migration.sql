-- F-100: record the price the applicant was shown when they submitted, and lock THAT price at approval (within 60 days of the application).
ALTER TABLE "Tenant" ADD COLUMN "appliedPriceMinor" INTEGER, ADD COLUMN "appliedPriceAt" TIMESTAMP(3);

CREATE OR REPLACE FUNCTION tenant_sync_locked_price() RETURNS trigger AS $$
BEGIN
  IF NEW."priceLockedAt" IS NOT NULL AND (
       (TG_OP = 'INSERT' AND NEW."lockedPriceMinor" IS NULL)
       OR (TG_OP = 'UPDATE' AND NEW."priceLockedAt" IS DISTINCT FROM OLD."priceLockedAt"
           AND NEW."lockedPriceMinor" IS NOT DISTINCT FROM OLD."lockedPriceMinor")
     ) THEN
    NEW."lockedPriceMinor" := COALESCE(
      (NEW."customPriceOverride" * 100)::int,
      -- F-100: an application approved from pending keeps the price shown at submit (same plan, applied within the last 60 days).
      CASE WHEN TG_OP = 'UPDATE' AND OLD.status::text = 'pending' AND NEW.status::text = 'active'
                AND NEW."appliedPriceMinor" IS NOT NULL AND NEW."appliedPriceAt" IS NOT NULL
                AND NEW."appliedPriceAt" > (now() - interval '60 days') AND NEW."plan" IS NOT DISTINCT FROM OLD."plan"
           THEN NEW."appliedPriceMinor" END,
      (SELECT (p."listPrice" * 100)::int FROM "Plan" p WHERE p."tier" = NEW."plan"));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
ALTER FUNCTION tenant_sync_locked_price() SET search_path = public;
