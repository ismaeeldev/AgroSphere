-- Module 5.2 fix: section_content_published_unique (Module 4.2) was keyed on
-- (pageKey, sectionKey, locale) ONLY — not per tenant. That made "at most one published row per
-- section" a GLOBAL rule across every tenant AND the platform's own tenantId-NULL marketing content:
-- the moment the Marketing Site's published home/hero row existed, seeding ANY tenant's own
-- published home/hero section (Module 5.2's approval seed, lib/tenant-content-seed.ts) failed with
-- a unique violation, rolling back every approval. Found by actually approving a real test tenant.
--
-- Corrected scope: one published row per (tenant, pageKey, sectionKey, locale). COALESCE maps the
-- platform-owned NULL tenantId to '' so platform rows are still deduplicated among themselves
-- (plain NULLs would be treated as distinct by a unique index, silently dropping that guarantee).
-- Draft/published coexistence is unchanged (still a partial index on published rows only).
DROP INDEX IF EXISTS section_content_published_unique;

CREATE UNIQUE INDEX section_content_published_unique
  ON "SectionContent" (COALESCE("tenantId", ''), "pageKey", "sectionKey", "locale")
  WHERE "publishedAt" IS NOT NULL;
