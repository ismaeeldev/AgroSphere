-- Module 8.4: single-purpose SECURITY DEFINER lookup (same pattern as get_user_tenant_context).
-- The payment-confirmation webhook has no tenant context; Session.client_reference_id carries only
-- the order id. Returns ONLY the tenantId. Hand-written, applied via the Neon driver.
CREATE OR REPLACE FUNCTION get_order_tenant_context(p_order_id TEXT)
RETURNS TABLE(tenant_id TEXT) SECURITY DEFINER SET search_path = public AS $$
  SELECT "tenantId" FROM "Order" WHERE id = p_order_id;
$$ LANGUAGE sql STABLE;

GRANT EXECUTE ON FUNCTION get_order_tenant_context(TEXT) TO app_user;
