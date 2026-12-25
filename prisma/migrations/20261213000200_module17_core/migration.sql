-- Module 17 (Live Visual Editor) M1: core schema. Additive only: nullable columns / constant defaults (metadata-only), new tables, no backfill, no isCore.
-- Existing SectionContent rows keep blockType NULL (= sectionKey). Rollback = deploy the previous code; nothing here is ever dropped.
-- CHECK constraints are added NOT VALID (no table scan under ACCESS EXCLUSIVE); they are VALIDATEd by a separate statement after this migration
-- (see scripts/module17-validate-checks.mts), because VALIDATE CONSTRAINT must not run inside this migration transaction.

-- 1. SectionContent: block identity, variant, token style, per-device visibility, editor label, content-only concurrency token (17.17 §9.5).
ALTER TABLE "SectionContent"
  ADD COLUMN "blockType" TEXT,
  ADD COLUMN "variant" TEXT,
  ADD COLUMN "style" JSONB,
  ADD COLUMN "deviceVisibility" JSONB,
  ADD COLUMN "label" VARCHAR(40),
  ADD COLUMN "contentVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "SectionContent" ADD CONSTRAINT "SectionContent_style_size" CHECK ("style" IS NULL OR octet_length("style"::text) <= 2048) NOT VALID;
ALTER TABLE "SectionContent" ADD CONSTRAINT "SectionContent_deviceVisibility_size" CHECK ("deviceVisibility" IS NULL OR octet_length("deviceVisibility"::text) <= 200) NOT VALID;

-- 2. Tenant kill switch (env LIVE_EDITOR_DISABLED=1 is the global one).
ALTER TABLE "Tenant" ADD COLUMN "liveEditorDisabled" BOOLEAN NOT NULL DEFAULT false;

-- 3. PageLayoutDraft: the ONLY storage for an unpublished layout; json = {slots,hidden,removed}; updatedAt = draftLayoutVersion.
CREATE TABLE "PageLayoutDraft" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "pageKey" TEXT NOT NULL,
  "json" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PageLayoutDraft_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PageLayoutDraft_json_size" CHECK (octet_length("json"::text) <= 32768),
  CONSTRAINT "PageLayoutDraft_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PageLayoutDraft_tenantId_pageKey_key" ON "PageLayoutDraft"("tenantId", "pageKey");

-- 4. PageRevision: one row per page publish (history/restore source). Keep-last-50 pruning is application logic.
CREATE TABLE "PageRevision" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "pageKey" TEXT NOT NULL,
  "publishedBy" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "layoutJson" JSONB NOT NULL,
  "sectionRevisionIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "summaryJson" JSONB,
  CONSTRAINT "PageRevision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PageRevision_layoutJson_size" CHECK (octet_length("layoutJson"::text) <= 32768),
  CONSTRAINT "PageRevision_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PageRevision_tenantId_pageKey_publishedAt_idx" ON "PageRevision"("tenantId", "pageKey", "publishedAt" DESC);

-- 5. EditorIdempotency: Idempotency-Key replay store (24 h TTL, swept daily by a later step).
CREATE TABLE "EditorIdempotency" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "status" INTEGER NOT NULL DEFAULT 0,
  "responseJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EditorIdempotency_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EditorIdempotency_responseJson_size" CHECK ("responseJson" IS NULL OR octet_length("responseJson"::text) <= 8192),
  CONSTRAINT "EditorIdempotency_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EditorIdempotency_tenantId_userId_key_route_key" ON "EditorIdempotency"("tenantId", "userId", "key", "route");
CREATE INDEX "EditorIdempotency_createdAt_idx" ON "EditorIdempotency"("createdAt");

-- 6. RLS on every new table (same pattern as DemoChatUse).
ALTER TABLE "PageLayoutDraft" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PageLayoutDraft" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "PageLayoutDraft";
CREATE POLICY tenant_isolation ON "PageLayoutDraft"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PageLayoutDraft" TO app_user;

ALTER TABLE "PageRevision" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PageRevision" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "PageRevision";
CREATE POLICY tenant_isolation ON "PageRevision"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "PageRevision" TO app_user;

ALTER TABLE "EditorIdempotency" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EditorIdempotency" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "EditorIdempotency";
CREATE POLICY tenant_isolation ON "EditorIdempotency"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "EditorIdempotency" TO app_user;

-- 7. PageConfig page-key whitelist widened to every PAGE_KEYS value now AND the keys 17.10 will add to PAGE_KEYS (so 17.10 needs no migration).
-- NOT VALID: new/updated rows are checked immediately; existing rows are validated by the separate VALIDATE step.
ALTER TABLE "PageConfig" DROP CONSTRAINT "PageConfig_pageKey_known";
ALTER TABLE "PageConfig" ADD CONSTRAINT "PageConfig_pageKey_known"
  CHECK ("pageKey" IN (
    'home','products','case-studies','nearby-help','precision-dose','cart','profile','about',
    'product-detail','bundles','bundle-detail','checkout','checkout-success','login','signup','forgot-password','reset-password',
    'verify-email','profile-orders','returns','policy-privacy','policy-terms','diagnose','chatbot','not-found'
  )) NOT VALID;
