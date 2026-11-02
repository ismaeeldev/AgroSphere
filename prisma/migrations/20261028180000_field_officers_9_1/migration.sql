-- Module 9.1: Field Officers (SRS 3.6). Hand-written; applied over the Neon driver (see
-- PROJECT-STATE.md), then `prisma generate`.

CREATE TYPE "OfficerAvailability" AS ENUM ('available', 'busy', 'offline');

CREATE TABLE "Officer" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "image" TEXT,
    "phone" TEXT NOT NULL,
    "whatsapp" TEXT,
    "experience" TEXT,
    "specializations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "platformVerified" BOOLEAN NOT NULL DEFAULT false,
    "correctionRequestedAt" TIMESTAMP(3),
    "correctionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Officer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Officer_name_nonblank" CHECK (char_length(btrim("name")) BETWEEN 1 AND 120),
    CONSTRAINT "Officer_phone_nonblank" CHECK (char_length(btrim("phone")) BETWEEN 3 AND 32)
);
CREATE INDEX "Officer_name_idx" ON "Officer"("name");

CREATE TABLE "OfficerTenantListing" (
    "id" TEXT NOT NULL,
    "officerId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "availability" "OfficerAvailability" NOT NULL DEFAULT 'available',
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "rating" DECIMAL(3,2) NOT NULL DEFAULT 0,
    "reviewsCount" INTEGER NOT NULL DEFAULT 0,
    "consentRecordedAt" TIMESTAMP(3) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OfficerTenantListing_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OfficerTenantListing_lat_range" CHECK ("lat" BETWEEN -90 AND 90),
    CONSTRAINT "OfficerTenantListing_lng_range" CHECK ("lng" BETWEEN -180 AND 180),
    CONSTRAINT "OfficerTenantListing_rating_range" CHECK ("rating" BETWEEN 0 AND 5),
    CONSTRAINT "OfficerTenantListing_reviews_nonneg" CHECK ("reviewsCount" >= 0),
    CONSTRAINT "OfficerTenantListing_role_nonblank" CHECK (char_length(btrim("role")) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX "OfficerTenantListing_tenantId_officerId_key" ON "OfficerTenantListing"("tenantId", "officerId");
CREATE INDEX "OfficerTenantListing_officerId_idx" ON "OfficerTenantListing"("officerId");
ALTER TABLE "OfficerTenantListing" ADD CONSTRAINT "OfficerTenantListing_officerId_fkey"
  FOREIGN KEY ("officerId") REFERENCES "Officer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OfficerTenantListing" ADD CONSTRAINT "OfficerTenantListing_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Officer: platform-level, NO tenantId. Read-all, write-nothing for the tenant-scoped role
-- (see the model comment in schema.prisma for why this differs from SectionContent's OR-clause).
ALTER TABLE "Officer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Officer" FORCE ROW LEVEL SECURITY;
CREATE POLICY officer_read_all ON "Officer" FOR SELECT USING (true);
GRANT SELECT ON "Officer" TO app_user;

-- OfficerTenantListing: ordinary direct-tenantId template.
ALTER TABLE "OfficerTenantListing" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OfficerTenantListing" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OfficerTenantListing"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "OfficerTenantListing" TO app_user;

-- The two tenant-initiated writes SRS 3.6 needs, as narrow SECURITY DEFINER functions (owner role
-- has BYPASSRLS, same mechanism as get_user_tenant_context / get_order_tenant_context).
-- create_officer: INSERT-only; can never modify an existing identity.
CREATE OR REPLACE FUNCTION create_officer(
  p_id TEXT, p_name TEXT, p_image TEXT, p_phone TEXT, p_whatsapp TEXT, p_experience TEXT, p_specializations TEXT[]
) RETURNS TEXT SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO "Officer" ("id", "name", "image", "phone", "whatsapp", "experience", "specializations", "updatedAt")
  VALUES (p_id, btrim(p_name), p_image, btrim(p_phone), NULLIF(btrim(p_whatsapp), ''), NULLIF(btrim(p_experience), ''),
          COALESCE(p_specializations, ARRAY[]::TEXT[]), CURRENT_TIMESTAMP)
  RETURNING "id";
$$ LANGUAGE sql VOLATILE;

-- flag_officer_correction: sets ONLY the review flag, and only while no flag is pending, so a second
-- staff member cannot overwrite the first note. Returns true when it flagged, false otherwise.
CREATE OR REPLACE FUNCTION flag_officer_correction(p_officer_id TEXT, p_note TEXT)
RETURNS BOOLEAN SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (
    UPDATE "Officer" SET "correctionRequestedAt" = CURRENT_TIMESTAMP,
                         "correctionNote" = left(btrim(p_note), 500),
                         "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = p_officer_id AND "correctionRequestedAt" IS NULL
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM u);
$$ LANGUAGE sql VOLATILE;

REVOKE ALL ON FUNCTION create_officer(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION flag_officer_correction(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_officer(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[]) TO app_user;
GRANT EXECUTE ON FUNCTION flag_officer_correction(TEXT, TEXT) TO app_user;
