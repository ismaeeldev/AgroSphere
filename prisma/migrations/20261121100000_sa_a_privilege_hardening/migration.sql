-- SA-A-14: the BYPASSRLS analytics role (platform_analytics_role) held table-level SELECT on "User" and could therefore read every account's
-- passwordHash and (encrypted) mfaSecret across all tenants. Its callers are a closed set of raw/aggregate queries that never need those two
-- columns. Replace the table grant with a column grant that omits them. (Columns added to "User" later must be granted explicitly if the
-- analytics role needs them: fail-closed on purpose.) Idempotent.
DO $$
DECLARE cols text;
BEGIN
  SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position) INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'User' AND column_name NOT IN ('passwordHash', 'mfaSecret');
  EXECUTE 'REVOKE SELECT ON "User" FROM platform_analytics_role';
  EXECUTE format('GRANT SELECT (%s) ON "User" TO platform_analytics_role', cols);
END $$;

-- SA-A-15: the three SECURITY DEFINER trigger functions of the billing module had no pinned search_path and kept the default PUBLIC EXECUTE.
ALTER FUNCTION feature_flag_sync_seat_cap() SET search_path = public, pg_temp;
ALTER FUNCTION tenant_sync_locked_price() SET search_path = public, pg_temp;
ALTER FUNCTION tenant_sync_staff_seat_cap() SET search_path = public, pg_temp;
REVOKE ALL ON FUNCTION feature_flag_sync_seat_cap() FROM PUBLIC;
REVOKE ALL ON FUNCTION tenant_sync_locked_price() FROM PUBLIC;
REVOKE ALL ON FUNCTION tenant_sync_staff_seat_cap() FROM PUBLIC;
