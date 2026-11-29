-- F-3323: diagnosis follow-up has its own toggle (it used to ride on the smart assistant flag).
-- Backfill keeps today's behaviour: a store that had follow-up through the smart assistant keeps it.
ALTER TABLE "Tenant" ADD COLUMN "diagnosisFollowupEnabled" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Tenant" SET "diagnosisFollowupEnabled" = "chatAgentEnabled";
