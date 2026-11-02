-- Real bug found during Module 5.4's live verification: ImpersonationSession.tenantId is ALWAYS
-- a real tenant id (the impersonated tenant) by design, never NULL — but every write to this
-- table happens from a platform admin acting with NO tenant-scoped session of their own
-- (withPlatformContext, same pattern as every other platform-initiated write in this project).
-- The original tenant_isolation policy only ever let a row through when
-- tenantId = current_setting('app.tenant_id'), which is never true for a platform-context
-- request (app.tenant_id is unset). Confirmed live: INSERT failed with
-- "new row violates row-level security policy for table ImpersonationSession" (error 42501).
--
-- Unlike AuditLog's existing OR-branch (tenantId IS NULL AND app.is_platform_context = 'true'),
-- this table's rows never have a null tenantId, so the fix can't gate on that — a platform-context
-- actor is legitimately allowed to read/write ANY tenant's ImpersonationSession row regardless of
-- tenantId's value, since launching/ending an impersonation session against a specific tenant is
-- exactly what this feature does. The OR-branch here is unconditional on tenantId once
-- app.is_platform_context is true.
DROP POLICY tenant_isolation ON "ImpersonationSession";
CREATE POLICY tenant_isolation ON "ImpersonationSession"
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR current_setting('app.is_platform_context', true) = 'true'
  )
  WITH CHECK (
    "tenantId" = current_setting('app.tenant_id', true)
    OR current_setting('app.is_platform_context', true) = 'true'
  );
