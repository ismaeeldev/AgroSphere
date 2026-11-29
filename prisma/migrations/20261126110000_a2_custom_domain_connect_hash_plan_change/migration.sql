-- A2 audit (additive only): SD-443 custom domain verification, SD-417 Connect account id blind index, SD-102 self-service plan change.
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "customDomainVerifiedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "Tenant_customDomain_verified_key" ON "Tenant" (lower("customDomain")) WHERE "customDomainVerifiedAt" IS NOT NULL AND "customDomain" IS NOT NULL;

ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "stripeConnectAccountIdHash" TEXT;
CREATE INDEX IF NOT EXISTS "Tenant_stripeConnectAccountIdHash_idx" ON "Tenant" ("stripeConnectAccountIdHash");

-- SD-102: pending (period-end) downgrade, cancel-at-period-end, mirrored Stripe subscription status/period end.
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "pendingPlan" "PlanTier";
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "pendingPlanAcknowledgedOverQuota" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "subscriptionStatus" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "currentPeriodEnd" TIMESTAMP(3);
