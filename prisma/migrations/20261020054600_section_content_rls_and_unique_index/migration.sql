-- SRS 0.7's second documented RLS exception: SectionContent rows are visible when the row is
-- tenant-scoped and matches the current tenant context, OR when it is platform-owned
-- (tenant_id IS NULL). Unlike every other RLS policy in this project (Module 2.6), this one uses
-- current_setting(..., true) — the missing-ok flag — because the Marketing Site queries this
-- table with ZERO tenant context set at all (SRS 1.11), and the policy must still correctly
-- return the tenant_id IS NULL rows in that exact scenario without current_setting erroring.
ALTER TABLE "SectionContent" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "SectionContent"
  USING ("tenantId" IS NULL OR "tenantId" = current_setting('app.tenant_id', true)::text);

-- Real correctness requirement, not polish: the @@index on (pageKey, sectionKey, locale) in the
-- Prisma schema is NOT a uniqueness constraint. Nothing stops two different rows sharing the same
-- (page_key, section_key, locale) from both being published simultaneously, which would
-- double-render that section on the public page. A plain UNIQUE(page_key, section_key, locale)
-- is the WRONG fix — it would break intentional draft/published coexistence (a published_at:
-- null draft revision must be able to exist alongside its still-live published predecessor while
-- someone previews it, per SRS 3.10.2a). This partial unique index, scoped to published rows
-- only, allows unlimited drafts per tuple while guaranteeing at most one published row.
CREATE UNIQUE INDEX section_content_published_unique
  ON "SectionContent" ("pageKey", "sectionKey", "locale")
  WHERE "publishedAt" IS NOT NULL;
