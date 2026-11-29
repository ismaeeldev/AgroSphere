-- F-116: trial reminder cadence (T-7, T-3, T-1, trial ended, last grace day); the highest stage already sent is stored so each is sent once. Additive.
ALTER TABLE "Tenant" ADD COLUMN "trialReminderStage" INTEGER NOT NULL DEFAULT 0;
UPDATE "Tenant" SET "trialReminderStage" = 2 WHERE "trialReminderSentAt" IS NOT NULL;
