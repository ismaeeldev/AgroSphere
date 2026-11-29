-- DEC-1 / DEC-4 (owner decisions): additive, nullable / default-false, no backfill (existing tenants stay grandfathered; no existing user is opted in).
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "trialReminderSentAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "marketingOptIn" BOOLEAN NOT NULL DEFAULT false;
