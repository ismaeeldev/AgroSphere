-- PasswordResetToken is indirectly tenant-scoped (via User.tenantId, no direct tenantId column
-- of its own), so per SRS 0.7 it gets the join-based RLS template Module 2.6 established for
-- OrderItem/ChatMessage — a new table added a full module after Module 2.6 closed still needs
-- this before real data lands in it, per this sub-module's own explicit instruction.
ALTER TABLE "PasswordResetToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PasswordResetToken" FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "PasswordResetToken"
  USING (EXISTS (
    SELECT 1 FROM "User" WHERE "User".id = "PasswordResetToken"."userId"
      AND (
        "User"."tenantId" = current_setting('app.tenant_id', true)
        OR ("User"."tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
      )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "User" WHERE "User".id = "PasswordResetToken"."userId"
      AND (
        "User"."tenantId" = current_setting('app.tenant_id', true)
        OR ("User"."tenantId" IS NULL AND current_setting('app.is_platform_context', true) = 'true')
      )
  ));
