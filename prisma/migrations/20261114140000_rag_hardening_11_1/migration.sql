-- Module 11 hardening (additive only).
-- 1) Embedding claim: a re-queued / concurrent pipeline run claims NULL-embedding chunks before the paid call, so a
--    chunk can never be embedded (and billed) twice. A claim older than the lease is treated as abandoned.
ALTER TABLE "DocumentChunk" ADD COLUMN IF NOT EXISTS "embedClaimedAt" TIMESTAMP(3);

-- 2) A chunk must belong to a document of the SAME tenant: composite FK (tenantId, documentId) -> TenantDocument(tenantId, id).
CREATE UNIQUE INDEX IF NOT EXISTS "TenantDocument_tenantId_id_key" ON "TenantDocument" ("tenantId", "id");
ALTER TABLE "DocumentChunk"
  ADD CONSTRAINT "DocumentChunk_tenant_document_fkey"
  FOREIGN KEY ("tenantId", "documentId") REFERENCES "TenantDocument" ("tenantId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
-- NOT VALID first (no long lock while adding), then validate existing rows (aborts the migration if any chunk is cross-tenant).
ALTER TABLE "DocumentChunk" VALIDATE CONSTRAINT "DocumentChunk_tenant_document_fkey";

-- 3) Stuck-document sweeper across ALL tenants. Platform RLS cannot list TenantDocument, so a narrow SECURITY DEFINER
--    function returns ONLY ids + tenant ids of processing documents without a heartbeat (no content, no URLs).
CREATE OR REPLACE FUNCTION rag_list_stuck_documents(p_minutes INT, p_limit INT DEFAULT 200)
RETURNS TABLE(id TEXT, tenant_id TEXT)
SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d."tenantId" FROM "TenantDocument" d
  WHERE d.status = 'processing' AND d."progressAt" < now() - make_interval(mins => p_minutes)
  ORDER BY d."progressAt" ASC
  LIMIT LEAST(GREATEST(p_limit, 1), 500);
$$ LANGUAGE sql STABLE;
REVOKE ALL ON FUNCTION rag_list_stuck_documents(INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rag_list_stuck_documents(INT, INT) TO app_user;
