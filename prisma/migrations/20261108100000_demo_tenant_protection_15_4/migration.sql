-- Module 15.4 (SRS 5.22.1): database-level protection of the permanent demo tenant.
-- A demo tenant (isDemo = true) can never be deleted, soft-deleted, suspended/cancelled, re-planned, renamed to a new
-- subdomain or have isDemo flipped - by ANY code path - unless the session explicitly declares maintenance via
-- set_config('app.demo_maintenance', 'true', true) (only lib/demo/provision.ts does, to restore the canonical row).
-- A real tenant also cannot be flipped INTO a demo tenant outside maintenance (isDemo is not tenant- or app-editable).
CREATE OR REPLACE FUNCTION demo_tenant_protect() RETURNS trigger AS $$
BEGIN
  IF coalesce(current_setting('app.demo_maintenance', true), '') = 'true' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."isDemo" THEN
      RAISE EXCEPTION 'The demo tenant cannot be deleted' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."isDemo" THEN
    IF NEW."isDemo" IS DISTINCT FROM OLD."isDemo"
       OR NEW."plan" IS DISTINCT FROM OLD."plan"
       OR NEW."subdomain" IS DISTINCT FROM OLD."subdomain"
       OR NEW."deletedAt" IS NOT NULL
       OR NEW."hardDeletedAt" IS NOT NULL
       OR NEW."status" IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'The demo tenant is locked (plan, status, subdomain and isDemo cannot change)' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW."isDemo" THEN
    RAISE EXCEPTION 'A tenant cannot be converted into a demo tenant' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tenant_demo_protect ON "Tenant";
CREATE TRIGGER tenant_demo_protect BEFORE UPDATE OR DELETE ON "Tenant"
  FOR EACH ROW EXECUTE FUNCTION demo_tenant_protect();
