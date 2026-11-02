-- Module 8 audit: the two SECURITY DEFINER lookups (8.4 / 8.5) had EXECUTE left on PUBLIC (the
-- Postgres default for new functions). Only the application role may call them.
REVOKE ALL ON FUNCTION get_order_tenant_context(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION get_order_by_payment_intent(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_order_tenant_context(TEXT) TO app_user;
GRANT EXECUTE ON FUNCTION get_order_by_payment_intent(TEXT) TO app_user;
