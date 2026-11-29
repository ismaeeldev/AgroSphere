-- Module 13.2: editable dormant-tenant rule on the existing PlatformSettings singleton (13.1 created the table).
ALTER TABLE "PlatformSettings" ADD COLUMN IF NOT EXISTS "dormantOrderThreshold" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "PlatformSettings" ADD COLUMN IF NOT EXISTS "dormantWindowDays" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "PlatformSettings" DROP CONSTRAINT IF EXISTS "PlatformSettings_dormant_range";
ALTER TABLE "PlatformSettings" ADD CONSTRAINT "PlatformSettings_dormant_range" CHECK ("dormantOrderThreshold" BETWEEN 1 AND 1000 AND "dormantWindowDays" BETWEEN 7 AND 365);
