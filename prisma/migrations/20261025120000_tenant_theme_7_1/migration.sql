-- Module 7.1: TenantTheme (SRS 0.6 entity + Module 6.2's customizedAt).
--
-- Hand-written from `prisma migrate diff` output with the DocumentChunk.embedding /
-- DocumentChunk_embedding_idx DROP statements deliberately REMOVED — per PROJECT-STATE.md's
-- standing rule, Prisma's DSL cannot see the pgvector column and always proposes dropping it.

CREATE TABLE "TenantTheme" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "primaryColor" TEXT NOT NULL DEFAULT '#1B5E20',
    "secondaryColor" TEXT NOT NULL DEFAULT '#4CAF50',
    "accentColor" TEXT NOT NULL DEFAULT '#C9A227',
    "fontFamily" TEXT NOT NULL DEFAULT 'geist-sans',
    "logoUrl" TEXT,
    "faviconUrl" TEXT,
    "customizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantTheme_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TenantTheme_tenantId_key" ON "TenantTheme"("tenantId");

ALTER TABLE "TenantTheme" ADD CONSTRAINT "TenantTheme_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Database-level backstop: colors must be plain #RGB or #RRGGBB hex (Module 9.6 step 2a stores hex only).
-- The Storefront layout ALSO validates on read (lib/storefront/tenant-theme.ts) since this value
-- is emitted into CSS custom properties.
ALTER TABLE "TenantTheme" ADD CONSTRAINT "TenantTheme_color_hex" CHECK (
  "primaryColor" ~ '^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$'
  AND "secondaryColor" ~ '^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$'
  AND "accentColor" ~ '^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$'
);

-- Row-Level Security: STANDARD tenant_isolation template (direct non-nullable tenantId), explicit
-- WITH CHECK mirroring USING, FORCE RLS as defense-in-depth, per Module 2.6's conventions.
ALTER TABLE "TenantTheme" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TenantTheme" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TenantTheme"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "TenantTheme" TO app_user;
