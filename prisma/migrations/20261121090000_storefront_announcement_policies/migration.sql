-- SF-C: storefront announcement bar, store-closed notice and tenant privacy/terms text.
-- Tenant is the tenancy root (no RLS policy), so plain nullable columns; no backfill needed (NULL = feature off).
ALTER TABLE "Tenant"
  ADD COLUMN "announcementText" TEXT,
  ADD COLUMN "announcementLink" TEXT,
  ADD COLUMN "announcementEndsAt" TIMESTAMP(3),
  ADD COLUMN "storeClosedMessage" TEXT,
  ADD COLUMN "privacyPolicy" TEXT,
  ADD COLUMN "termsPolicy" TEXT;
