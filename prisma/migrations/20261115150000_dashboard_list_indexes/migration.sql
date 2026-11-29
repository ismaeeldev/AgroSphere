-- Dashboard list query plans (third pass follow-up). Measured with EXPLAIN (ANALYZE, BUFFERS) on a 20,000 rows-per-table tenant
-- (docs/DASHBOARD-REDESIGN.md, "Index review"). Every list sorts by (createdAt DESC, id DESC) inside one tenant, so each index below is
-- tenant-first and matches that ORDER BY exactly (no Incremental Sort, deterministic regardless of how skewed the table is across tenants).
-- Additive and idempotent. Superseded narrower indexes are dropped (their column list is a left prefix of the new one).

-- Order: "all orders" view and the invoice register (status NOT IN (...) cannot use the (tenantId, status, createdAt) index for ordering).
CREATE INDEX IF NOT EXISTS "Order_tenantId_createdAt_id_idx" ON "Order" ("tenantId", "createdAt" DESC, "id" DESC);

-- SupportTicket (tenant -> platform tickets): paged list, deep pages.
CREATE INDEX IF NOT EXISTS "SupportTicket_tenantId_createdAt_id_idx" ON "SupportTicket" ("tenantId", "createdAt" DESC, "id" DESC);
DROP INDEX IF EXISTS "SupportTicket_tenantId_createdAt_idx";

-- DiagnosisRequest: newest-first log, plus sort-by-disease / disease filter / distinct disease options.
CREATE INDEX IF NOT EXISTS "DiagnosisRequest_tenantId_createdAt_id_idx" ON "DiagnosisRequest" ("tenantId", "createdAt" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "DiagnosisRequest_tenantId_detectedDisease_createdAt_id_idx" ON "DiagnosisRequest" ("tenantId", "detectedDisease", "createdAt" DESC, "id" DESC);
DROP INDEX IF EXISTS "DiagnosisRequest_tenantId_createdAt_idx";

-- CustomerMessage (support inbox): open / resolved (status first) and the unfiltered "all" view.
CREATE INDEX IF NOT EXISTS "CustomerMessage_tenantId_status_createdAt_id_idx" ON "CustomerMessage" ("tenantId", "status", "createdAt" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "CustomerMessage_tenantId_createdAt_id_idx" ON "CustomerMessage" ("tenantId", "createdAt" DESC, "id" DESC);
DROP INDEX IF EXISTS "CustomerMessage_tenantId_status_createdAt_idx";

-- ProductReview: the Reviews page (newest across all products) had only the per-product index.
CREATE INDEX IF NOT EXISTS "ProductReview_tenantId_createdAt_id_idx" ON "ProductReview" ("tenantId", "createdAt" DESC, "id" DESC);

-- Product: list ORDER BY name, id.
CREATE INDEX IF NOT EXISTS "Product_tenantId_name_id_idx" ON "Product" ("tenantId", "name", "id");
DROP INDEX IF EXISTS "Product_tenantId_name_idx";

-- NOT added: pg_trgm GIN indexes for ILIKE '%term%' search. pg_trgm IS available on Neon and the indexes were built and measured, but under the
-- tenant RLS policies the app role (app_user, no BYPASSRLS) cannot use them: ILIKE (texticlike) is not LEAKPROOF, so Postgres evaluates it only as a
-- filter after the policy qual, never as an index condition (verified with enable_seqscan=off: still Index Scan on tenantId + Filter). They were
-- dropped again; search stays a tenant-bounded filter (about 6 ms per 20,000 rows). See docs/DASHBOARD-REDESIGN.md.
