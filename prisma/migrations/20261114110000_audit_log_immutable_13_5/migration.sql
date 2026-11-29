-- Module 13.5 audit: AuditLog is an evidentiary, append-only record. RLS already limits who can touch rows, but the table owner /
-- any future code path could still UPDATE or DELETE them, so the database itself now refuses. The ONE exception is the Module 14.5
-- retention sweep (lib/retention/sweep.ts), which hard-deletes rows older than 7 years inside a transaction that first runs
-- set_config('app.audit_retention','on', true) (transaction-local, so it can never leak to a pooled connection). UPDATE is never allowed.
-- Additive and idempotent (CREATE OR REPLACE / DROP TRIGGER IF EXISTS).
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_log_immutable_trg ON "AuditLog";
CREATE TRIGGER audit_log_immutable_trg BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
