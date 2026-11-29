-- RAG-2: tool-using assistant flag + per-tool disable list, answer feedback (thumbs), guided diagnosis follow-up state.
-- Additive only. Tenant RLS on both new tables; both cascade with their parent (ChatMessage / DiagnosisRequest / Tenant).
ALTER TABLE "Tenant" ADD COLUMN "chatAgentEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Tenant" ADD COLUMN "chatAgentToolsDisabled" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE "ChatMessageFeedback" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "chatMessageId" TEXT NOT NULL,
  "raterKey" TEXT NOT NULL,
  "rating" TEXT NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChatMessageFeedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ChatMessageFeedback_rating_check" CHECK ("rating" IN ('up', 'down')),
  CONSTRAINT "ChatMessageFeedback_reason_check" CHECK ("reason" IS NULL OR "rating" = 'down')
);
CREATE UNIQUE INDEX "ChatMessageFeedback_chatMessageId_raterKey_key" ON "ChatMessageFeedback"("chatMessageId", "raterKey");
CREATE INDEX "ChatMessageFeedback_tenantId_rating_createdAt_idx" ON "ChatMessageFeedback"("tenantId", "rating", "createdAt" DESC);
ALTER TABLE "ChatMessageFeedback" ADD CONSTRAINT "ChatMessageFeedback_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMessageFeedback" ADD CONSTRAINT "ChatMessageFeedback_chatMessageId_fkey" FOREIGN KEY ("chatMessageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChatMessageFeedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ChatMessageFeedback" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "ChatMessageFeedback";
CREATE POLICY tenant_isolation ON "ChatMessageFeedback"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "ChatMessageFeedback" TO app_user;

CREATE TABLE "DiagnosisFollowup" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "diagnosisRequestId" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  "step" INTEGER NOT NULL DEFAULT 0,
  "answers" JSONB NOT NULL DEFAULT '{}',
  "nonce" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiagnosisFollowup_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DiagnosisFollowup_state_check" CHECK ("state" IN ('asking', 'done')),
  CONSTRAINT "DiagnosisFollowup_step_check" CHECK ("step" >= 0 AND "step" <= 4)
);
CREATE UNIQUE INDEX "DiagnosisFollowup_diagnosisRequestId_key" ON "DiagnosisFollowup"("diagnosisRequestId");
CREATE INDEX "DiagnosisFollowup_tenantId_createdAt_idx" ON "DiagnosisFollowup"("tenantId", "createdAt");
ALTER TABLE "DiagnosisFollowup" ADD CONSTRAINT "DiagnosisFollowup_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiagnosisFollowup" ADD CONSTRAINT "DiagnosisFollowup_diagnosisRequestId_fkey" FOREIGN KEY ("diagnosisRequestId") REFERENCES "DiagnosisRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiagnosisFollowup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DiagnosisFollowup" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "DiagnosisFollowup";
CREATE POLICY tenant_isolation ON "DiagnosisFollowup"
  USING ("tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "DiagnosisFollowup" TO app_user;
