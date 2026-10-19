-- Row-Level Security policies — per SRS 0.7, "the single most important section in the document."
--
-- Every policy below uses the two-argument current_setting(..., true) form, never the
-- one-argument form, so a missing app.tenant_id (a forgotten SET LOCAL anywhere upstream) fails
-- CLOSED to zero rows rather than raising a hard SQL error or — far worse — defaulting open.
--
-- Every policy specifies an explicit WITH CHECK mirroring its USING clause, so a write carrying a
-- mismatched tenant_id is rejected outright at INSERT/UPDATE time, not merely hidden from later
-- reads under USING alone.

-- ========================================================================
-- STANDARD tenant_isolation POLICY — tables with a direct, non-nullable tenantId
-- ========================================================================

ALTER TABLE "Category" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Category"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "Product" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Product"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Order"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "Bundle" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Bundle"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "TenantDocument" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TenantDocument"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "DocumentChunk" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DocumentChunk"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "ChatSession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ChatSession"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "DiagnosisRequest" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DiagnosisRequest"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "FieldData" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "FieldData"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "ProductReview" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ProductReview"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

ALTER TABLE "ImpersonationSession" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ImpersonationSession"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));

-- ========================================================================
-- JOIN-BASED tenant_isolation POLICY — tables with no direct tenantId column
-- ========================================================================

ALTER TABLE "OrderItem" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OrderItem"
  USING (EXISTS (
    SELECT 1 FROM "Order" WHERE "Order".id = "OrderItem"."orderId"
      AND "Order"."tenantId" = current_setting('app.tenant_id', true)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "Order" WHERE "Order".id = "OrderItem"."orderId"
      AND "Order"."tenantId" = current_setting('app.tenant_id', true)
  ));

ALTER TABLE "ChatMessage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ChatMessage"
  USING (EXISTS (
    SELECT 1 FROM "ChatSession" WHERE "ChatSession".id = "ChatMessage"."chatSessionId"
      AND "ChatSession"."tenantId" = current_setting('app.tenant_id', true)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "ChatSession" WHERE "ChatSession".id = "ChatMessage"."chatSessionId"
      AND "ChatSession"."tenantId" = current_setting('app.tenant_id', true)
  ));

-- TicketReply joins to SupportTicket, whose own tenantId is itself nullable — a reply on a
-- pre-sales ticket is correctly visible only under the same platform-context rule the parent
-- ticket uses, inherited automatically by joining to the parent's own already-correctly-gated
-- row (SupportTicket's own policy below), with no separate OR-null branch needed here.
ALTER TABLE "TicketReply" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "TicketReply"
  USING (EXISTS (
    SELECT 1 FROM "SupportTicket" WHERE "SupportTicket".id = "TicketReply"."ticketId"
      AND (
        "SupportTicket"."tenantId" = current_setting('app.tenant_id', true)
        OR ("SupportTicket"."tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
      )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "SupportTicket" WHERE "SupportTicket".id = "TicketReply"."ticketId"
      AND (
        "SupportTicket"."tenantId" = current_setting('app.tenant_id', true)
        OR ("SupportTicket"."tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
      )
  ));

-- ========================================================================
-- MODIFIED POLICY — nullable tenantId + platform-context escape
-- ========================================================================

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "User"
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  )
  WITH CHECK (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  );

ALTER TABLE "SupportTicket" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "SupportTicket"
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  )
  WITH CHECK (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  );

-- AuditLog: platform-context sessions see their own null-tenant entries under this policy. The
-- dedicated cross-tenant audit view (SRS 2.7) additionally needs to see ALL tenants' entries —
-- that is NOT granted by this ordinary policy and must go through platform_analytics_role's
-- BYPASSRLS instead (see below), never by loosening this policy itself.
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "AuditLog"
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  )
  WITH CHECK (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  );

ALTER TABLE "StripeWebhookEvent" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "StripeWebhookEvent"
  USING (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  )
  WITH CHECK (
    "tenantId" = current_setting('app.tenant_id', true)
    OR ("tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
  );

-- ========================================================================
-- platform_analytics_role — SRS 0.7's SOLE sanctioned BYPASSRLS escape hatch
-- ========================================================================
--
-- Scope limits Module 13 (which wires this role into actual application code) MUST honor —
-- written here as the authoritative, permanent text per SRS 0.7, not left for Module 13 to
-- rediscover independently:
--   (i)  Every query run under this role must be AGGREGATE-ONLY (COUNT/SUM/AVG/groupBy) —
--        never a raw row-returning SELECT of individual tenant-scoped records (e.g. never
--        `SELECT * FROM "Order"` under this role, even though BYPASSRLS technically permits it
--        at the database-permission level — this specific restriction is an APPLICATION-LAYER
--        convention Module 13 must enforce in code, the database itself does not block it).
--   (ii) Every query executed under this role must be logged to "AuditLog" with
--        action = 'platform_analytics_query', so BYPASSRLS usage itself remains auditable
--        rather than an invisible, unlogged escape hatch.
-- This role is used EXCLUSIVELY by the narrow set of cross-tenant aggregate query functions
-- backing Super Admin's analytics dashboard (SRS 2.4.1, 2.4.2) — never by any tenant-scoped or
-- dashboard-facing code path, and never mixed into the general-purpose Prisma client every other
-- module uses (see lib/prisma.ts's own comment to this effect).
-- The password below is a placeholder for migration-file completeness and tracked-schema
-- history, never a real credential — the actual password lives only in .env.local
-- (PLATFORM_ANALYTICS_DB_PASSWORD, never committed), generated via `openssl rand -base64 24`.
-- Whoever runs this migration against a new environment must immediately ALTER ROLE
-- platform_analytics_role to a freshly generated password for that environment.
CREATE ROLE platform_analytics_role WITH BYPASSRLS LOGIN PASSWORD 'CHANGE_ME_ON_EVERY_ENVIRONMENT';
GRANT SELECT ON ALL TABLES IN SCHEMA public TO platform_analytics_role;
