-- Module 12.7: indexes for the tenant-visible audit log (keyset on createdAt,id within a tenant, and the actor filter).
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_createdAt_id_idx" ON "AuditLog" ("tenantId", "createdAt" DESC, "id" DESC);
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_actorUserId_createdAt_idx" ON "AuditLog" ("tenantId", "actorUserId", "createdAt" DESC);
