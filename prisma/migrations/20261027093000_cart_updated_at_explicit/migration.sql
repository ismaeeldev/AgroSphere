-- Module 7.4 follow-up: Cart.updatedAt is no longer Prisma `@updatedAt` (which is client-side and
-- needs no DB default) but an explicitly-maintained "last cart activity" column with a DB default.
-- Reason: getCart's find-or-create must be a NATIVE `INSERT ... ON CONFLICT` upsert, which Prisma
-- only emits when the upsert's `update` clause is non-empty; with @updatedAt that (no-op) update
-- would also bump updatedAt on every cart VIEW, corrupting the abandoned-cart job's input.
-- Found from the real query log during 7.4's build (`update: {}` produced SELECT-then-INSERT).
ALTER TABLE "Cart" ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
