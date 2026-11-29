-- Module 12.1 audit (qa12c): case- and whitespace-insensitive SKU uniqueness, enforced by the database.
-- The application treats SKUs as unique per tenant ignoring case and surrounding spaces (lower(btrim(sku)) pre-check in
-- lib/product-create.ts and the import engine), but the only unique index (product_tenant_sku_idx) is case-sensitive, so
-- two concurrent writers using "ABC" and "abc" both passed the pre-check and both inserted. This expression index closes
-- that race (the writers map the resulting unique violation to the existing duplicate-SKU error). Additive; the
-- case-sensitive index is kept. Prisma's schema DSL cannot express expression indexes (same limitation as the original).
CREATE UNIQUE INDEX IF NOT EXISTS "product_tenant_sku_ci_idx" ON "Product" ("tenantId", lower(btrim("sku"))) WHERE "sku" IS NOT NULL;
