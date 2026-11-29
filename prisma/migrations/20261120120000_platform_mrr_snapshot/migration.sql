-- Super Admin audit C: daily per-tenant MRR snapshot (history for net revenue retention). Platform-wide table, deliberately has no
-- tenant-scoped RLS (like Plan / PlatformSettings): "tenantRef" is a plain reference, not a tenant-isolation column.
CREATE TABLE "PlatformMrrSnapshot" (
  "day" DATE NOT NULL,
  "tenantRef" TEXT NOT NULL,
  "plan" "PlanTier" NOT NULL,
  "mrrMinor" INTEGER NOT NULL,
  CONSTRAINT "PlatformMrrSnapshot_pkey" PRIMARY KEY ("day", "tenantRef")
);
CREATE INDEX "PlatformMrrSnapshot_tenantRef_idx" ON "PlatformMrrSnapshot"("tenantRef");
GRANT SELECT, INSERT, UPDATE, DELETE ON "PlatformMrrSnapshot" TO app_user;
