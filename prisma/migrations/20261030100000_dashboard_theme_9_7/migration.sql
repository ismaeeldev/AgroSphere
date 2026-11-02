-- Module 9.7: Dashboard Theme Customization. Hand-written; applied over the Neon driver, then `prisma generate`.
CREATE TABLE "DashboardTheme" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "primaryColor" TEXT,
    "secondaryColor" TEXT,
    "accentColor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DashboardTheme_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DashboardTheme_primaryColor_hex" CHECK ("primaryColor" IS NULL OR "primaryColor" ~ '^#[0-9A-Fa-f]{6}$'),
    CONSTRAINT "DashboardTheme_secondaryColor_hex" CHECK ("secondaryColor" IS NULL OR "secondaryColor" ~ '^#[0-9A-Fa-f]{6}$'),
    CONSTRAINT "DashboardTheme_accentColor_hex" CHECK ("accentColor" IS NULL OR "accentColor" ~ '^#[0-9A-Fa-f]{6}$')
);
CREATE UNIQUE INDEX "DashboardTheme_tenantId_key" ON "DashboardTheme"("tenantId");
ALTER TABLE "DashboardTheme" ADD CONSTRAINT "DashboardTheme_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DashboardTheme" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DashboardTheme" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DashboardTheme"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "DashboardTheme" TO app_user;
