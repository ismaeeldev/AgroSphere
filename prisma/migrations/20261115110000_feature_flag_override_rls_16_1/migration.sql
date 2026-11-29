-- Module 16.1 security sweep: FeatureFlagTenantOverride carries a tenantId but was created (13.3) with NO row-level security
-- ("platform configuration, like FeatureFlag/Plan"). SRS 0.7 makes RLS mandatory for every tenant-keyed table, so a tenant-context
-- query could read every other store's flag overrides. Close it:
--   * SELECT: the row's own tenant (app.tenant_id) or the platform context (app.is_platform_context, set only by withPlatformContext).
--   * INSERT / UPDATE / DELETE: platform context only (a tenant must never write its own override).
-- Application reads were moved to withTenantContext / withPlatformContext in the same change (lib/platform-settings/flag-overrides.ts).
ALTER TABLE "FeatureFlagTenantOverride" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FeatureFlagTenantOverride" FORCE ROW LEVEL SECURITY;

CREATE POLICY ffto_select ON "FeatureFlagTenantOverride" FOR SELECT
  USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY ffto_insert ON "FeatureFlagTenantOverride" FOR INSERT
  WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY ffto_update ON "FeatureFlagTenantOverride" FOR UPDATE
  USING (current_setting('app.is_platform_context', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY ffto_delete ON "FeatureFlagTenantOverride" FOR DELETE
  USING (current_setting('app.is_platform_context', true) = 'true');
