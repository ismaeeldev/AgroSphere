-- SA-A-12 (SRS-matrix SA-173): tamper EVIDENCE for the append-only AuditLog. The 13.5 trigger blocks UPDATE/DELETE, but anyone who can
-- run set_config('app.audit_retention','on') (or disable the trigger as table owner) can still rewrite history silently. A nightly job
-- seals each completed UTC day into one HMAC (keyed with a server-side secret that is NOT in the database) chained to the previous
-- anchor, and re-verifies the sealed days; a changed, deleted or back-dated row breaks the digest. Anchor rows are themselves
-- append-only (trigger below; the only delete path is the retention sweep flag, as for AuditLog). Platform-context RLS only. Idempotent.
CREATE TABLE IF NOT EXISTS "AuditLogAnchor" (
  "day" TEXT NOT NULL,
  "rowCount" INTEGER NOT NULL,
  "digest" TEXT NOT NULL,
  "prevDigest" TEXT,
  "sealedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLogAnchor_pkey" PRIMARY KEY ("day"),
  CONSTRAINT "AuditLogAnchor_day_fmt" CHECK ("day" ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT "AuditLogAnchor_digest_hex" CHECK ("digest" ~ '^[0-9a-f]{64}$')
);

ALTER TABLE "AuditLogAnchor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLogAnchor" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "AuditLogAnchor";
CREATE POLICY platform_only ON "AuditLogAnchor" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, DELETE ON "AuditLogAnchor" TO app_user;

CREATE OR REPLACE FUNCTION audit_log_anchor_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLogAnchor is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_log_anchor_immutable_trg ON "AuditLogAnchor";
CREATE TRIGGER audit_log_anchor_immutable_trg BEFORE UPDATE OR DELETE ON "AuditLogAnchor" FOR EACH ROW EXECUTE FUNCTION audit_log_anchor_immutable();
