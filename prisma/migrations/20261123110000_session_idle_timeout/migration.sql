-- DEC-3 (additive): per-session idle window in seconds, so the sliding refresh needs no RLS-protected User read. NULL (existing rows) = legacy 30-day sliding.
ALTER TABLE "Session" ADD COLUMN "idleTimeoutSeconds" INTEGER;
