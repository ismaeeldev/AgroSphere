// Module 11 rg1 - the per-tenant switch for the improved RAG path (hybrid search + rerank + query rewrite + grounding check).
// Mechanism: the process environment, read on EVERY call (no restart-time caching), because it needs no schema change, no new
// table and no new audit action, and rollback is one env edit.
//   RAG_V2_TENANTS = "*" | "tenantId1,tenantId2"   tenants that get the improvements (default: unset = nobody = current behaviour)
//   RAG_V2_DISABLE = "1"                            global kill switch, wins over everything
// The current (v1) retrieval stays the default and the automatic fallback when the new path throws.

export function ragV2Enabled(tenantId: string, env: Record<string, string | undefined> = process.env): boolean {
  if (!tenantId) return false;
  if (env.RAG_V2_DISABLE === "1") return false;
  const raw = (env.RAG_V2_TENANTS ?? "").trim();
  if (!raw) return false;
  if (raw === "*") return true;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(tenantId);
}
