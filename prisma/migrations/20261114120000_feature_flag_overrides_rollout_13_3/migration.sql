-- Module 13.3 follow-up: per-tenant feature-flag overrides and per-feature rollout percent (additive).
-- Platform configuration like FeatureFlag/Plan: NO RLS by design (written/read by platform code and the plan guard only; the
-- app_user grants below are the same as FeatureFlag). Precedence (lib/platform-settings/flag-rollout.ts): tenant override > rollout percent > tier default.
CREATE TABLE "FeatureFlagTenantOverride" (
  "id"         TEXT         NOT NULL,
  "tenantId"   TEXT         NOT NULL,
  "featureKey" TEXT         NOT NULL,
  "enabled"    BOOLEAN      NOT NULL,
  "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"  TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeatureFlagTenantOverride_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FeatureFlagTenantOverride_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "FeatureFlagTenantOverride_tenantId_featureKey_key" ON "FeatureFlagTenantOverride"("tenantId","featureKey");
CREATE INDEX "FeatureFlagTenantOverride_featureKey_idx" ON "FeatureFlagTenantOverride"("featureKey");

CREATE TABLE "FeatureFlagRollout" (
  "featureKey"     TEXT         NOT NULL,
  "rolloutPercent" INTEGER      NOT NULL,
  "updatedAt"      TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeatureFlagRollout_pkey" PRIMARY KEY ("featureKey"),
  CONSTRAINT "FeatureFlagRollout_percent_range" CHECK ("rolloutPercent" >= 0 AND "rolloutPercent" <= 100)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON "FeatureFlagTenantOverride" TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON "FeatureFlagRollout" TO app_user;
