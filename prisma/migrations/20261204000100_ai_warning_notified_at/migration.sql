ALTER TABLE "AiWarningState" ADD COLUMN "notifiedAt" TIMESTAMP(3);
-- Rows written before this column existed were already notified (their e-mail was attempted when they were claimed).
UPDATE "AiWarningState" SET "notifiedAt" = "createdAt";
