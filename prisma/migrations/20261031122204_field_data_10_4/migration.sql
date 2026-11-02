-- Module 10.4: Field Mapping persistence. SRS 4.11 (save requires auth) wins over SRS 0.6's nullable
-- anonymousId: FieldData is authenticated-only, so anonymousId and the XOR check are removed,
-- customerId becomes NOT NULL, and simulatedHealth becomes the single simulatedAnalysis JSON snapshot.
ALTER TABLE "FieldData" DROP CONSTRAINT IF EXISTS field_data_identity_xor;
DELETE FROM "FieldData" WHERE "customerId" IS NULL;
DROP INDEX IF EXISTS "FieldData_anonymousId_idx";
ALTER TABLE "FieldData" DROP COLUMN "anonymousId";
ALTER TABLE "FieldData" DROP CONSTRAINT "FieldData_customerId_fkey";
ALTER TABLE "FieldData" ALTER COLUMN "customerId" SET NOT NULL;
ALTER TABLE "FieldData" ADD CONSTRAINT "FieldData_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FieldData" RENAME COLUMN "simulatedHealth" TO "simulatedAnalysis";
UPDATE "FieldData" SET "simulatedAnalysis" = '{}'::jsonb WHERE "simulatedAnalysis" IS NULL;
ALTER TABLE "FieldData" ALTER COLUMN "simulatedAnalysis" SET NOT NULL;
ALTER TABLE "FieldData" ADD CONSTRAINT "FieldData_name_len" CHECK (char_length(btrim("name")) BETWEEN 1 AND 60);
ALTER TABLE "FieldData" ADD CONSTRAINT "FieldData_area_positive" CHECK ("areaAcres" > 0 AND "perimeter" > 0);
DROP INDEX IF EXISTS "FieldData_customerId_idx";
CREATE INDEX "FieldData_tenantId_customerId_createdAt_idx" ON "FieldData"("tenantId", "customerId", "createdAt");
