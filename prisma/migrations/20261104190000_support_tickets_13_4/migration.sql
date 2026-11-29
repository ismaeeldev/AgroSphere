-- Module 13.4: support tickets. slaBreachAt (existing) is the SLA deadline.
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "submittedByUserId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "resolvedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "SupportTicket_status_createdAt_id_idx" ON "SupportTicket"("status","createdAt","id");
CREATE INDEX IF NOT EXISTS "SupportTicket_tenantId_createdAt_idx" ON "SupportTicket"("tenantId","createdAt");
-- Platform staff must see/act on tenant tickets (existing policy only exposes tenantId IS NULL to platform context).
DROP POLICY IF EXISTS platform_all ON "SupportTicket";
CREATE POLICY platform_all ON "SupportTicket" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
DROP POLICY IF EXISTS platform_all ON "TicketReply";
CREATE POLICY platform_all ON "TicketReply" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
-- Reply thread is append-only.
REVOKE UPDATE, DELETE ON "TicketReply" FROM app_user;
