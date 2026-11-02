-- Module 6.3 (SRS 3.4.1) — case-insensitive unique category name per tenant.
-- Prisma's schema DSL cannot express a functional index (lower(name)), so this is a raw-SQL
-- follow-up migration, same pattern used by earlier partial/functional indexes in this project.
-- Uses the database's default collation for lower() — non-ASCII case-folding edge cases are an
-- accepted, known MVP limitation per the 6.3 spec, not a blocking requirement.
CREATE UNIQUE INDEX "category_tenant_name_lower_idx" ON "Category" ("tenantId", lower("name"));
