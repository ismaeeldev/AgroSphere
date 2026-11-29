-- F-1696: addresses that hard-bounced or complained are suppressed (the send wrapper skips them) so the shared sending domain keeps its reputation.
CREATE TABLE IF NOT EXISTS "EmailSuppression" (
  "email" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'resend_webhook',
  "detail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "hits" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "EmailSuppression_pkey" PRIMARY KEY ("email")
);
ALTER TABLE "EmailSuppression" ENABLE ROW LEVEL SECURITY; ALTER TABLE "EmailSuppression" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_only ON "EmailSuppression";
CREATE POLICY platform_only ON "EmailSuppression" FOR ALL USING (current_setting('app.is_platform_context', true) = 'true') WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "EmailSuppression" TO app_user;
