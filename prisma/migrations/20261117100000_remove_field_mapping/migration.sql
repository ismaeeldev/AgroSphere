-- Product decision 2026-11-16: the Field Mapping feature (Module 10.4) is REMOVED (no product sense).
-- Deploy ORDER: apply this migration TOGETHER WITH the new code (same release). Old code that still
-- reads "FieldData" would fail once the table is gone; new code never touches it.
-- Dev data was exported to a backup before this ran. Nothing unrelated is touched.

-- 1. Rows that reference the removed feature (plan matrix, per-tenant overrides, CMS visibility + copy).
DELETE FROM "FeatureFlagTenantOverride" WHERE "featureKey" = 'field-mapping';
DELETE FROM "FeatureFlagRollout" WHERE "featureKey" = 'field-mapping';
DELETE FROM "FeatureFlag" WHERE "featureKey" = 'field-mapping';
DELETE FROM "SectionContent" WHERE "pageKey" = 'field-mapping';
DELETE FROM "PageConfig" WHERE "pageKey" = 'field-mapping';

-- 2. PageConfig whitelist CHECKs no longer list the page.
ALTER TABLE "PageConfig" DROP CONSTRAINT "PageConfig_pageKey_known";
ALTER TABLE "PageConfig" DROP CONSTRAINT "PageConfig_core_pages_always_enabled";
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_pageKey_known"
  CHECK ("pageKey" IN ('home','products','case-studies','nearby-help','precision-dose','cart','profile'));
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_core_pages_always_enabled"
  CHECK ("isEnabled" OR "pageKey" IN ('case-studies','nearby-help','precision-dose'));

-- 3. The table (its RLS policy, indexes, CHECKs and FKs go with it).
DROP TABLE "FieldData";
