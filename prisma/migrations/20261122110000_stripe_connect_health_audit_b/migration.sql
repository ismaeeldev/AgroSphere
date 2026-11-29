-- Audit B U-5: Stripe Connect health observability on the platform's tenant list (SA-112). Tenant is the tenancy root (no RLS); nullable, no backfill.
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "stripeLastAccountEventAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "stripeDisabledReason" TEXT,
  ADD COLUMN IF NOT EXISTS "stripeDeauthorizedAt" TIMESTAMP(3);
