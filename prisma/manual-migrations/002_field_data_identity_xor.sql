-- MANUAL MIGRATION — same reasoning as 001_vector_column_and_identity_xor.sql: a cross-column
-- XOR CHECK constraint cannot be expressed in Prisma's schema DSL, so it's applied directly here,
-- outside Prisma's tracked migrate flow (see 001's header comment for the full explanation of why
-- this lives at prisma/manual-migrations/, not prisma/migrations/manual/).
--
-- This is a SEPARATE file from 001, not an addition to it — 001 was already applied against the
-- live database before this constraint was written, and 001 is deliberately idempotent-unsafe
-- (no IF NOT EXISTS), so re-running it in full to add one more statement would fail loudly on its
-- already-applied ADD COLUMN/CREATE INDEX lines. Numbered manual migration files apply in order,
-- same convention as Prisma's own timestamp-ordered migrations, just outside its tooling.
--
-- FieldData.customerId XOR FieldData.anonymousId — same guest-identity discipline Module 2.4
-- established for ChatSession/DiagnosisRequest (see SRS 0.6/0.7), now extended to FieldData.
ALTER TABLE "FieldData" ADD CONSTRAINT field_data_identity_xor
  CHECK (("customerId" IS NOT NULL AND "anonymousId" IS NULL) OR ("customerId" IS NULL AND "anonymousId" IS NOT NULL));
