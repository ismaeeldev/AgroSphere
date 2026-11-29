-- Module 13.5 hardening: the audit_log_immutable trigger already refuses UPDATE, but app_user also should not hold the privilege.
-- DELETE is deliberately KEPT: the Module 14.5 retention sweep (lib/retention/sweep.ts) runs as app_user and deletes rows older
-- than 7 years inside a transaction that sets app.audit_retention (the trigger's only allowed path). INSERT/SELECT unchanged.
REVOKE UPDATE ON "AuditLog" FROM app_user;
