-- Module 17 M4 (17.11): announcement bar variant + optional heading font. Additive and nullable; no backfill (NULL = today's look).
-- "Tenant" and "TenantTheme" policies are unchanged (per row, not per column).
ALTER TABLE "Tenant" ADD COLUMN "announcementVariant" TEXT;
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_announcementVariant_check" CHECK ("announcementVariant" IS NULL OR "announcementVariant" IN ('info', 'offer', 'warning'));
ALTER TABLE "TenantTheme" ADD COLUMN "headingFontFamily" TEXT;
