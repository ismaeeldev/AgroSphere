-- MANUAL MIGRATION — intentionally OUTSIDE Prisma's normal migration flow.
--
-- Why: Prisma's schema-drift detection does not understand the `vector` Postgres type or HNSW
-- indexes. If this SQL were included in prisma/migrations/<timestamp>_*/migration.sql, the next
-- `prisma migrate dev` / `db push` would see the embedding column and HNSW index as "drift" not
-- represented in schema.prisma and attempt to DROP them.
--
-- Location note: SRS 0.7 describes this as living in "prisma/migrations/manual/" — but on this
-- Prisma version (7.10.0), `prisma migrate status` recursively scans EVERY subfolder of
-- prisma/migrations/, including one named "manual", and reports it as a pending/unapplied
-- migration (confirmed directly: it did, during this sub-module's build). That literal path is
-- provably broken against this Prisma version's scanner, so this file instead lives at
-- prisma/manual-migrations/ (a sibling of prisma/migrations/, never scanned by Prisma's tooling)
-- while keeping the same intent SRS 0.7 describes: versioned separately, never picked up by
-- `prisma migrate status` / `migrate dev` / `migrate deploy`.
--
-- STANDING OPERATIONAL RULE, confirmed directly during this sub-module's build: running
-- `prisma migrate diff --from-config-datasource prisma7.config.ts --to-schema prisma/schema.prisma
-- --script` against a database that already has this manual migration applied WILL compute a
-- DROP INDEX + DROP COLUMN for the embedding column/HNSW index, because schema.prisma has no
-- knowledge of either (and never will — the vector type has no Prisma DSL equivalent). This diff
-- is NOT auto-applied by `migrate status`/`migrate deploy` (confirmed: both report "up to date"
-- and ignore this file entirely, since it never becomes a tracked migration). The danger is
-- specifically an interactive `prisma migrate dev` run — NEVER accept/confirm a migrate dev
-- prompt that proposes dropping "embedding" or anything named "DocumentChunk_embedding_idx" (or
-- the two identity_xor CHECK constraints) on this or any future environment. If `migrate dev`
-- ever needs to run after a real schema.prisma change, review its proposed SQL first and reject
-- it if it touches these.
--
-- HOW TO APPLY (do this manually, in order, on every new environment — local, staging,
-- production — right after the corresponding numbered base migration from the normal
-- prisma/migrations/ flow has been applied):
--   1. Open Neon's SQL Editor (or connect via `psql` using DIRECT_URL) for the target environment.
--   2. Paste and run this entire file's SQL, top to bottom, exactly as written.
--   3. Confirm success by querying pg_indexes for an index on "DocumentChunk" using "hnsw", and
--      pg_constraint for "chat_session_identity_xor" / "diagnosis_request_identity_xor".
-- This file is idempotent-unsafe (no IF NOT EXISTS on the ADD COLUMN) deliberately — re-running
-- it against an environment where it already applied is a mistake to catch loudly, not silently
-- no-op past.

-- (a) The embedding column — pgvector's `vector` type has no native Prisma DSL equivalent.
ALTER TABLE "DocumentChunk" ADD COLUMN embedding vector(1536);

-- (b) HNSW index, not IVFFlat — per SRS 0.7, this workload is write-heavy (tenants continuously
-- upload/delete documents) and IVFFlat's bulk-retrain requirement degrades badly under that.
CREATE INDEX ON "DocumentChunk" USING hnsw (embedding vector_cosine_ops);

-- (c) Guest-identity XOR constraints — userId XOR anonymousId, never both, never neither.
-- Lives in this same manual-migration file because both are raw-SQL additions Prisma's normal
-- migration flow can't express (a cross-column XOR CHECK is not expressible in the schema DSL).
ALTER TABLE "ChatSession" ADD CONSTRAINT chat_session_identity_xor
  CHECK (("userId" IS NOT NULL AND "anonymousId" IS NULL) OR ("userId" IS NULL AND "anonymousId" IS NOT NULL));
ALTER TABLE "DiagnosisRequest" ADD CONSTRAINT diagnosis_request_identity_xor
  CHECK (("userId" IS NOT NULL AND "anonymousId" IS NULL) OR ("userId" IS NULL AND "anonymousId" IS NOT NULL));
