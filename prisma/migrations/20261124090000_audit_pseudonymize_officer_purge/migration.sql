-- Closing pass F (item 4): audit-log PII vs erasure. Additive and idempotent.
-- (1) AuditLog stays append-only EXCEPT a narrow pseudonymisation path: a transaction that sets app.audit_pseudonymize='on' may UPDATE a row
--     only if every structural column (id, actorUserId, tenantId, action, targetType, targetId, createdAt) is unchanged, i.e. only
--     actorNameSnapshot and metadata can change. app_user gets column-level UPDATE on exactly those two columns.
-- (2) audit_scrub_pii(): recursive jsonb scrub of personal-data keys (email / name / phone / address) plus literal known emails.
-- (3) purge_tenant_officers(): SECURITY DEFINER (Officer is read-only for app_user) deleting a hard-deleting tenant's OfficerTenantListing
--     rows and any Officer left with no listing. Refuses unless the caller's tenant context equals the argument AND the tenant is soft-deleted.
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND current_setting('app.audit_pseudonymize', true) = 'on'
     AND (NEW."id", NEW."actorUserId", NEW."tenantId", NEW."action", NEW."targetType", NEW."targetId", NEW."createdAt")
         IS NOT DISTINCT FROM (OLD."id", OLD."actorUserId", OLD."tenantId", OLD."action", OLD."targetType", OLD."targetId", OLD."createdAt") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

GRANT UPDATE ("actorNameSnapshot", "metadata") ON "AuditLog" TO app_user;

CREATE OR REPLACE FUNCTION audit_scrub_pii(m jsonb, emails text[]) RETURNS jsonb AS $$
DECLARE
  k text; v jsonb; res jsonb; t text; e text;
BEGIN
  IF m IS NULL THEN RETURN m; END IF;
  IF jsonb_typeof(m) = 'object' THEN
    res := '{}'::jsonb;
    FOR k, v IN SELECT * FROM jsonb_each(m) LOOP
      IF k ~* '(e-?mail|name|phone|address|whatsapp)' AND jsonb_typeof(v) IN ('string', 'object', 'array') THEN
        res := res || jsonb_build_object(k, '[erased]');
      ELSE
        res := res || jsonb_build_object(k, audit_scrub_pii(v, emails));
      END IF;
    END LOOP;
    RETURN res;
  ELSIF jsonb_typeof(m) = 'array' THEN
    RETURN COALESCE((SELECT jsonb_agg(audit_scrub_pii(x, emails)) FROM jsonb_array_elements(m) x), '[]'::jsonb);
  ELSIF jsonb_typeof(m) = 'string' THEN
    t := m #>> '{}';
    IF emails IS NOT NULL THEN
      FOREACH e IN ARRAY emails LOOP
        IF e IS NOT NULL AND e <> '' THEN t := replace(t, e, '[erased]'); END IF;
      END LOOP;
    END IF;
    RETURN to_jsonb(t);
  END IF;
  RETURN m;
END;
$$ LANGUAGE plpgsql IMMUTABLE;
GRANT EXECUTE ON FUNCTION audit_scrub_pii(jsonb, text[]) TO app_user;

CREATE OR REPLACE FUNCTION purge_tenant_officers(p_tenant_id TEXT) RETURNS INTEGER SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n INTEGER := 0;
  oids TEXT[];
BEGIN
  IF p_tenant_id IS NULL OR p_tenant_id IS DISTINCT FROM current_setting('app.tenant_id', true) THEN
    RAISE EXCEPTION 'purge_tenant_officers: tenant context mismatch' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Tenant" WHERE "id" = p_tenant_id AND "deletedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'purge_tenant_officers: tenant is not soft-deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT "officerId"), ARRAY[]::TEXT[]) INTO oids FROM "OfficerTenantListing" WHERE "tenantId" = p_tenant_id;
  DELETE FROM "OfficerTenantListing" WHERE "tenantId" = p_tenant_id;
  WITH d AS (
    DELETE FROM "Officer" o WHERE o."id" = ANY(oids) AND NOT EXISTS (SELECT 1 FROM "OfficerTenantListing" l WHERE l."officerId" = o."id") RETURNING 1
  ) SELECT count(*) INTO n FROM d;
  RETURN n;
END;
$$ LANGUAGE plpgsql VOLATILE;
REVOKE ALL ON FUNCTION purge_tenant_officers(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION purge_tenant_officers(TEXT) TO app_user;
