-- Module 9.6 (Storefront CMS / Theme Editor).
-- 1. SectionContent.supersededAt: the version-history marker. A newly published revision supersedes
--    the previous live row instead of deleting it, so every prior published revision stays queryable
--    (SRS 3.10.2a) while the partial unique index still guarantees ONE live row per section.
-- 2. The "one live row" unique index now excludes superseded rows.
-- 3. At most ONE pending draft per (tenant, page, section, locale): Save Draft updates it in place.
-- 4. PageConfig: ONE row per (tenant, pageKey) for visibility (isEnabled) AND SEO metadata.

ALTER TABLE "SectionContent" ADD COLUMN "supersededAt" TIMESTAMP(3);

DROP INDEX IF EXISTS section_content_published_unique;
CREATE UNIQUE INDEX section_content_published_unique
  ON "SectionContent" (COALESCE("tenantId", ''), "pageKey", "sectionKey", "locale")
  WHERE "publishedAt" IS NOT NULL AND "supersededAt" IS NULL;

CREATE UNIQUE INDEX section_content_draft_unique
  ON "SectionContent" (COALESCE("tenantId", ''), "pageKey", "sectionKey", "locale")
  WHERE "publishedAt" IS NULL;

CREATE TABLE "PageConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "pageKey" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    "ogImage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PageConfig_pkey" PRIMARY KEY ("id"),
    -- Defense in depth for SRS 3.10.3: only these 8 keys exist, and the 4 mandatory commerce pages
    -- (products / cart / profile; checkout has no CMS page) can never be stored as disabled.
    CONSTRAINT "PageConfig_pageKey_known" CHECK ("pageKey" IN ('home','products','case-studies','nearby-help','field-mapping','precision-dose','cart','profile')),
    CONSTRAINT "PageConfig_core_pages_always_enabled" CHECK ("isEnabled" OR "pageKey" IN ('case-studies','nearby-help','field-mapping','precision-dose')),
    CONSTRAINT "PageConfig_meta_len" CHECK (char_length(COALESCE("metaTitle",'')) <= 200 AND char_length(COALESCE("metaDescription",'')) <= 500)
);
CREATE UNIQUE INDEX "PageConfig_tenantId_pageKey_key" ON "PageConfig"("tenantId", "pageKey");
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PageConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PageConfig" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PageConfig"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PageConfig" TO app_user;
