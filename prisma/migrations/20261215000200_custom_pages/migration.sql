-- Module 17 / 17.13 M3: custom pages. Additive only (two new tables, one CHECK extension, three FeatureFlag rows). No backfill. Rollback = feature off; nothing is dropped.
-- The CHECK is replaced NOT VALID (new/updated rows are checked at once); existing rows are validated by the separate VALIDATE step
-- (scripts/module17-validate-checks.mts), because VALIDATE CONSTRAINT must not run inside this migration transaction.

-- 1. CustomPage: a named list of blocks at /p/<slug>. Its blocks/SEO live under PageConfig/SectionContent pageKey = 'custom:<id>' (the id, never the slug).
CREATE TABLE "CustomPage" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "slug" VARCHAR(60) NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "showInNav" BOOLEAN NOT NULL DEFAULT false,
  "navLabel" VARCHAR(40),
  "navOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomPage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomPage_id_shape" CHECK ("id" ~ '^[a-z0-9]{8,32}$'),
  CONSTRAINT "CustomPage_slug_shape" CHECK (char_length("slug") BETWEEN 3 AND 60 AND "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT "CustomPage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CustomPage_tenantId_slug_key" ON "CustomPage"("tenantId", "slug");
CREATE INDEX "CustomPage_tenantId_isPublished_showInNav_navOrder_idx" ON "CustomPage"("tenantId", "isPublished", "showInNav", "navOrder");

-- 2. PageRedirect: old slug -> page (301 for 90 days after a slug change).
CREATE TABLE "PageRedirect" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "fromSlug" VARCHAR(60) NOT NULL,
  "toPageId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PageRedirect_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PageRedirect_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PageRedirect_toPageId_fkey" FOREIGN KEY ("toPageId") REFERENCES "CustomPage"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PageRedirect_tenantId_fromSlug_key" ON "PageRedirect"("tenantId", "fromSlug");
CREATE INDEX "PageRedirect_expiresAt_idx" ON "PageRedirect"("expiresAt");
CREATE INDEX "PageRedirect_toPageId_idx" ON "PageRedirect"("toPageId");

-- 3. RLS on both tables (same pattern as DemoChatUse).
ALTER TABLE "CustomPage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomPage" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "CustomPage";
CREATE POLICY tenant_isolation ON "CustomPage"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomPage" TO app_user;

ALTER TABLE "PageRedirect" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PageRedirect" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "PageRedirect";
CREATE POLICY tenant_isolation ON "PageRedirect"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PageRedirect" TO app_user;

-- 4. PageConfig page-key whitelist: the M1 list PLUS custom:<id> (the page's id, 8-32 lowercase letters/digits). NOT VALID, validated separately.
ALTER TABLE "PageConfig" DROP CONSTRAINT "PageConfig_pageKey_known";
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_pageKey_known"
  CHECK ("pageKey" IN (
    'home','products','case-studies','nearby-help','precision-dose','cart','profile','about',
    'product-detail','bundles','bundle-detail','checkout','checkout-success','login','signup','forgot-password','reset-password',
    'verify-email','profile-orders','returns','policy-privacy','policy-terms','diagnose','chatbot','not-found'
  ) OR "pageKey" ~ '^custom:[a-z0-9]{8,32}$') NOT VALID;

-- 5. Plan limit key `custom-pages` (Startup 3, Standard 10, Business 30).
INSERT INTO "FeatureFlag" ("id","tier","featureKey","enabled","numericLimit","updatedAt") VALUES
  ('ff_startup_custom-pages','startup','custom-pages',true,3,CURRENT_TIMESTAMP),
  ('ff_standard_custom-pages','standard','custom-pages',true,10,CURRENT_TIMESTAMP),
  ('ff_business_custom-pages','business','custom-pages',true,30,CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
