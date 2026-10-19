-- Partial unique index: platform-role User.email (tenantId IS NULL) must be globally unique.
--
-- Why raw SQL instead of Prisma's @@unique DSL: Postgres already enforces the (email, tenantId)
-- composite @@unique declared in schema.prisma, but a unique constraint treats NULL as distinct
-- per row — so two platform-role Users (tenantId = NULL) could both insert the same email without
-- violating that constraint. SRS 0.6 states platform-role email IS globally unique. Prisma 7.10's
-- schema DSL has no `where`-clause support for @@unique (a long-requested but still-unshipped
-- feature), so this specific constraint is expressed as a genuine partial unique index via raw SQL,
-- applied directly against the database rather than only existing in a draft that was never run.
CREATE UNIQUE INDEX "User_email_platform_unique" ON "User"("email") WHERE "tenantId" IS NULL;
