-- Partial unique index on (tenantId, sku) WHERE sku IS NOT NULL, per SRS 3.3.2.
-- Prisma's schema DSL has no `where`-clause support for @@unique yet (same limitation
-- documented on User's email/tenantId uniqueness in Module 2.2's migration) — this is the
-- real, DB-level backstop; the application layer's own pre-check (Product create/edit routes)
-- is a courtesy for a clean error message, not the actual guarantee.
CREATE UNIQUE INDEX "product_tenant_sku_idx" ON "Product"("tenantId", "sku") WHERE "sku" IS NOT NULL;
