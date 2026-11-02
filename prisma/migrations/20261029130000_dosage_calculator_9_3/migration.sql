-- Module 9.3: Dosage Calculator Configuration (SRS 3.8). Hand-written; applied over the Neon driver, then `prisma generate`.

CREATE TYPE "DosageUnit" AS ENUM ('liters', 'milliliters', 'kilograms', 'grams');

-- 3.8.3: exactly three fixed severity levels as scalar columns, same 0.1-5.0 bound as crops.
ALTER TABLE "Tenant"
  ADD COLUMN "severityMultiplierLow" DECIMAL(3,2) NOT NULL DEFAULT 1.0,
  ADD COLUMN "severityMultiplierModerate" DECIMAL(3,2) NOT NULL DEFAULT 1.5,
  ADD COLUMN "severityMultiplierSevere" DECIMAL(3,2) NOT NULL DEFAULT 2.0,
  ADD CONSTRAINT "Tenant_severityMultiplierLow_range" CHECK ("severityMultiplierLow" >= 0.1 AND "severityMultiplierLow" <= 5.0),
  ADD CONSTRAINT "Tenant_severityMultiplierModerate_range" CHECK ("severityMultiplierModerate" >= 0.1 AND "severityMultiplierModerate" <= 5.0),
  ADD CONSTRAINT "Tenant_severityMultiplierSevere_range" CHECK ("severityMultiplierSevere" >= 0.1 AND "severityMultiplierSevere" <= 5.0);

-- 3.8.1: crops.
CREATE TABLE "CropOption" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "multiplier" DECIMAL(3,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CropOption_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CropOption_multiplier_range" CHECK ("multiplier" >= 0.1 AND "multiplier" <= 5.0),
    CONSTRAINT "CropOption_name_nonblank" CHECK (char_length(btrim("name")) BETWEEN 1 AND 60),
    CONSTRAINT "CropOption_icon_nonblank" CHECK (char_length(btrim("icon")) BETWEEN 1 AND 40)
);
CREATE INDEX "CropOption_tenantId_idx" ON "CropOption"("tenantId");
CREATE UNIQUE INDEX "CropOption_tenantId_lower_name_key" ON "CropOption"("tenantId", lower("name"));
ALTER TABLE "CropOption" ADD CONSTRAINT "CropOption_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3.8.2: per-product dosage config; ON DELETE CASCADE is the DB-level backstop for the app cleanup.
CREATE TABLE "ProductDosageConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "baseDoseValue" DECIMAL(10,3) NOT NULL,
    "baseDoseUnit" "DosageUnit" NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductDosageConfig_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductDosageConfig_baseDoseValue_positive" CHECK ("baseDoseValue" > 0),
    CONSTRAINT "ProductDosageConfig_description_len" CHECK (char_length("description") <= 500)
);
CREATE UNIQUE INDEX "ProductDosageConfig_productId_key" ON "ProductDosageConfig"("productId");
CREATE INDEX "ProductDosageConfig_tenantId_idx" ON "ProductDosageConfig"("tenantId");
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "ProductDosageConfig_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "ProductDosageConfig_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ordinary direct-tenantId RLS template (Module 2.6).
ALTER TABLE "CropOption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CropOption" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CropOption"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "CropOption" TO app_user;

ALTER TABLE "ProductDosageConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductDosageConfig" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ProductDosageConfig"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "ProductDosageConfig" TO app_user;
