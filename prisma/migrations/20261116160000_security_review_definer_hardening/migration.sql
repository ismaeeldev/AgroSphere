-- Security review (docs/SECURITY-REVIEW.md, M-2 / L-1). Behaviour-preserving hardening of every SECURITY DEFINER function.
--
-- M-2: get_user_tenant_context, lookup_reset_token and lookup_staff_invite were created before the Module 8 audit revoked PUBLIC
--      EXECUTE from the other lookups and still carry the Postgres default (EXECUTE for PUBLIC). Only app_user (the application
--      role) is meant to call them. platform_analytics_role and any future role must not be able to enumerate user -> tenant
--      mappings or probe reset / invite token hashes through a definer that bypasses RLS.
-- L-1: search_path = public leaves pg_temp implicitly FIRST for relations, so a role that can create temp tables could shadow a
--      table the definer reads. Pinning "public, pg_temp" puts pg_temp last. Trigger functions that had no pinned path get one too.
--
-- All statements are idempotent and do not change any function body or signature.
REVOKE ALL ON FUNCTION get_user_tenant_context(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_reset_token(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION lookup_staff_invite(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_user_tenant_context(TEXT) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_reset_token(TEXT) TO app_user;
GRANT EXECUTE ON FUNCTION lookup_staff_invite(TEXT) TO app_user;

ALTER FUNCTION get_session_context(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION get_user_tenant_context(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION lookup_reset_token(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION lookup_staff_invite(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION get_order_tenant_context(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION get_order_by_payment_intent(TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION create_officer(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[]) SET search_path = public, pg_temp;
ALTER FUNCTION flag_officer_correction(TEXT, TEXT) SET search_path = public, pg_temp;
ALTER FUNCTION rag_list_stuck_documents(INTEGER, INTEGER) SET search_path = public, pg_temp;
ALTER FUNCTION feature_flag_sync_seat_cap() SET search_path = public, pg_temp;
ALTER FUNCTION tenant_sync_locked_price() SET search_path = public, pg_temp;
ALTER FUNCTION tenant_sync_staff_seat_cap() SET search_path = public, pg_temp;
