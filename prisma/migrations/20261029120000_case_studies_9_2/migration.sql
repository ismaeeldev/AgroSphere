-- Module 9.2: Case Studies (SRS 3.7). Hand-written; applied over the Neon driver, then `prisma generate`.

CREATE TABLE "CaseStudy" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "problem" TEXT NOT NULL DEFAULT '',
    "solution" TEXT NOT NULL DEFAULT '',
    "result" TEXT NOT NULL DEFAULT '',
    "yieldIncrease" TEXT,
    "crop" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "duration" TEXT NOT NULL DEFAULT '',
    "beforeImageUrl" TEXT,
    "afterImageUrl" TEXT,
    "productId" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "farmerName" TEXT NOT NULL DEFAULT '',
    "farmerAvatarUrl" TEXT,
    "timeline" JSONB NOT NULL DEFAULT '[]',
    "successRate" INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CaseStudy_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CaseStudy_timeline_is_array" CHECK (jsonb_typeof("timeline") = 'array'),
    CONSTRAINT "CaseStudy_timeline_max_60" CHECK (jsonb_array_length("timeline") <= 60),
    CONSTRAINT "CaseStudy_successRate_range" CHECK ("successRate" BETWEEN 0 AND 100),
    CONSTRAINT "CaseStudy_crop_nonblank" CHECK (char_length(btrim("crop")) BETWEEN 1 AND 80),
    CONSTRAINT "CaseStudy_location_nonblank" CHECK (char_length(btrim("location")) BETWEEN 1 AND 120),
    CONSTRAINT "CaseStudy_published_has_marker" CHECK (NOT "isPublished" OR "publishedAt" IS NOT NULL),
    CONSTRAINT "CaseStudy_published_min_content" CHECK (
      NOT "isPublished" OR (
        char_length(btrim(COALESCE("yieldIncrease", ''))) > 0
        AND char_length(COALESCE("beforeImageUrl", '')) > 0
        AND char_length(COALESCE("afterImageUrl", '')) > 0
      )
    )
);

CREATE INDEX "CaseStudy_tenantId_isPublished_idx" ON "CaseStudy"("tenantId", "isPublished");
CREATE INDEX "CaseStudy_tenantId_createdAt_idx" ON "CaseStudy"("tenantId", "createdAt");
CREATE INDEX "CaseStudy_productId_idx" ON "CaseStudy"("productId");
CREATE INDEX "CaseStudy_tags_gin_idx" ON "CaseStudy" USING GIN ("tags");

ALTER TABLE "CaseStudy" ADD CONSTRAINT "CaseStudy_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CaseStudy" ADD CONSTRAINT "CaseStudy_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- "Ever published" is permanent: once publishedAt is set it can never be changed or cleared,
-- not even by a buggy code path (the hard-delete block reads this column).
CREATE OR REPLACE FUNCTION case_study_published_at_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD."publishedAt" IS NOT NULL AND NEW."publishedAt" IS DISTINCT FROM OLD."publishedAt" THEN
    RAISE EXCEPTION 'CaseStudy.publishedAt is permanent once set' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "CaseStudy_publishedAt_immutable" BEFORE UPDATE ON "CaseStudy"
  FOR EACH ROW EXECUTE FUNCTION case_study_published_at_immutable();

-- Ordinary direct-tenantId RLS template (Module 2.6).
ALTER TABLE "CaseStudy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CaseStudy" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CaseStudy"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CaseStudy" TO app_user;
