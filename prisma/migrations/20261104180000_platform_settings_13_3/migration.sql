-- Module 13.3: platform staff invites, announcements (+ per-user dismissals), default content seed. Idempotent.
DO $$ BEGIN CREATE TYPE "AnnouncementSeverity" AS ENUM ('info','warning','critical'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "PlatformStaffInvite" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "invitedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformStaffInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlatformStaffInvite_tokenHash_key" ON "PlatformStaffInvite"("tokenHash");
CREATE INDEX IF NOT EXISTS "PlatformStaffInvite_email_idx" ON "PlatformStaffInvite"("email");

CREATE TABLE IF NOT EXISTS "PlatformAnnouncement" (
  "id" TEXT NOT NULL,
  "title" VARCHAR(80) NOT NULL,
  "body" TEXT NOT NULL,
  "severity" "AnnouncementSeverity" NOT NULL DEFAULT 'info',
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "targetPlan" "PlanTier",
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformAnnouncement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformAnnouncement_window" CHECK ("endDate" > "startDate"),
  CONSTRAINT "PlatformAnnouncement_body_len" CHECK (char_length("body") <= 2000)
);
CREATE INDEX IF NOT EXISTS "PlatformAnnouncement_active_idx" ON "PlatformAnnouncement"("isActive","startDate","endDate");

CREATE TABLE IF NOT EXISTS "AnnouncementDismissal" (
  "id" TEXT NOT NULL,
  "announcementId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnnouncementDismissal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AnnouncementDismissal_announcementId_userId_key" ON "AnnouncementDismissal"("announcementId","userId");
CREATE INDEX IF NOT EXISTS "AnnouncementDismissal_tenantId_idx" ON "AnnouncementDismissal"("tenantId");
DO $$ BEGIN ALTER TABLE "AnnouncementDismissal" ADD CONSTRAINT "AnnouncementDismissal_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "PlatformAnnouncement"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "AnnouncementDismissal" ADD CONSTRAINT "AnnouncementDismissal_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "DefaultContentSeed" (
  "id" TEXT NOT NULL DEFAULT 'singleton',
  "seedVersion" INTEGER NOT NULL DEFAULT 1,
  "sections" JSONB NOT NULL DEFAULT '{}',
  "catalog" JSONB NOT NULL DEFAULT '{}',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DefaultContentSeed_pkey" PRIMARY KEY ("id")
);
INSERT INTO "DefaultContentSeed" ("id") VALUES ('singleton') ON CONFLICT DO NOTHING;

-- RLS posture: invites are platform-context only (no tenant access). Seeds: platform writes; tenant-context transactions may SELECT
-- (onboarding reads the master inside the approve transaction). Announcements: tenants may READ (a scoped read path filters
-- plan/window/dismissals); only platform context writes. Dismissals: standard tenant isolation (+ platform read).
ALTER TABLE "PlatformStaffInvite" ENABLE ROW LEVEL SECURITY; ALTER TABLE "PlatformStaffInvite" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "PlatformStaffInvite";
CREATE POLICY platform_only ON "PlatformStaffInvite" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');

ALTER TABLE "DefaultContentSeed" ENABLE ROW LEVEL SECURITY; ALTER TABLE "DefaultContentSeed" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_write ON "DefaultContentSeed"; DROP POLICY IF EXISTS tenant_seed_read ON "DefaultContentSeed";
CREATE POLICY platform_write ON "DefaultContentSeed" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY tenant_seed_read ON "DefaultContentSeed" FOR SELECT USING (coalesce(current_setting('app.tenant_id', true), '') <> '');

ALTER TABLE "PlatformAnnouncement" ENABLE ROW LEVEL SECURITY; ALTER TABLE "PlatformAnnouncement" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_write ON "PlatformAnnouncement"; DROP POLICY IF EXISTS tenant_read ON "PlatformAnnouncement";
CREATE POLICY platform_write ON "PlatformAnnouncement" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY tenant_read ON "PlatformAnnouncement" FOR SELECT USING (coalesce(current_setting('app.tenant_id', true), '') <> '');

ALTER TABLE "AnnouncementDismissal" ENABLE ROW LEVEL SECURITY; ALTER TABLE "AnnouncementDismissal" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "AnnouncementDismissal";
CREATE POLICY tenant_isolation ON "AnnouncementDismissal" FOR ALL USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform_context', true) = 'true') WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "PlatformStaffInvite" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PlatformAnnouncement" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "AnnouncementDismissal" TO app_user;
GRANT SELECT, INSERT, UPDATE ON "DefaultContentSeed" TO app_user;
