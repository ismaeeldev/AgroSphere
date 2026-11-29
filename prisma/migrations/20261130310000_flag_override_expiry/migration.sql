-- F-627: a per-tenant feature override that turns a feature ON must carry a reason and an expiry (a free upgrade is a billing decision). Additive; existing rows stay valid (no expiry).
ALTER TABLE "FeatureFlagTenantOverride" ADD COLUMN "expiresAt" TIMESTAMP(3), ADD COLUMN "reason" TEXT;
