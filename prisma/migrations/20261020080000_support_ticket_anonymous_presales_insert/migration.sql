-- SRS 1.6's Contact/Sales form runs with genuinely zero tenant/platform session context (an
-- anonymous, unauthenticated visitor). Module 2.6's existing `tenant_isolation` policy on
-- SupportTicket DOES have an explicit WITH CHECK clause (not USING-only, contrary to this
-- sub-module's own spec's prose description — confirmed by reading the real migration SQL
-- directly), but that WITH CHECK still requires `app.is_platform_context = 'true'` even for a
-- tenant_id IS NULL row, which an anonymous zero-context request never has set. Without a
-- dedicated INSERT policy, every Contact-form submission would be rejected by RLS.
--
-- This is a narrow, purpose-specific exception — scoped to exactly one ticket type and one
-- operation (INSERT) — not a general RLS bypass: it does NOT touch or replace Module 2.6's
-- existing SELECT/UPDATE/DELETE policy, so a visitor can create a pre_sales ticket but can never
-- read it back, list other tickets, or read ANY existing ticket data.
CREATE POLICY pre_sales_anonymous_insert ON "SupportTicket"
  FOR INSERT
  WITH CHECK ("tenantId" IS NULL AND type = 'pre_sales');
