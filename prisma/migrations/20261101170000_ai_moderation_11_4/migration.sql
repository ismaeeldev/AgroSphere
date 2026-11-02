-- Module 11.4: moderation queue + AI spend history.
CREATE TYPE "ModerationContentType" AS ENUM ('document', 'chat_response', 'case_study');
CREATE TYPE "ModerationItemStatus" AS ENUM ('pending_review', 'flagged', 'approved', 'rejected', 'acknowledged', 'dismissed');

CREATE TABLE "ModerationItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contentType" "ModerationContentType" NOT NULL,
    "status" "ModerationItemStatus" NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "score" DECIMAL(4,3) NOT NULL DEFAULT 0,
    "documentId" TEXT,
    "chatMessageId" TEXT,
    "caseStudyId" TEXT,
    "contentSnapshot" TEXT,
    "resolutionNote" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ModerationItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ModerationItem_documentId_key" ON "ModerationItem"("documentId");
CREATE UNIQUE INDEX "ModerationItem_chatMessageId_key" ON "ModerationItem"("chatMessageId");
CREATE INDEX "ModerationItem_tenantId_idx" ON "ModerationItem"("tenantId");
CREATE INDEX "ModerationItem_status_createdAt_idx" ON "ModerationItem"("status", "createdAt");
CREATE INDEX "ModerationItem_caseStudyId_idx" ON "ModerationItem"("caseStudyId");
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "TenantDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_chatMessageId_fkey" FOREIGN KEY ("chatMessageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_caseStudyId_fkey" FOREIGN KEY ("caseStudyId") REFERENCES "CaseStudy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Exactly the subject column matching contentType is set; score is a 0..1 fraction.
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_subject_matches_type" CHECK (
  ("contentType" = 'document' AND "documentId" IS NOT NULL AND "chatMessageId" IS NULL AND "caseStudyId" IS NULL) OR
  ("contentType" = 'chat_response' AND "chatMessageId" IS NOT NULL AND "documentId" IS NULL AND "caseStudyId" IS NULL) OR
  ("contentType" = 'case_study' AND "caseStudyId" IS NOT NULL AND "documentId" IS NULL AND "chatMessageId" IS NULL));
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_score_range" CHECK ("score" >= 0 AND "score" <= 1);

ALTER TABLE "ModerationItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ModerationItem" FORCE ROW LEVEL SECURITY;
-- Tenant (own rows) or platform may read/insert; ONLY platform context may change or delete a row.
CREATE POLICY moderation_select ON "ModerationItem" FOR SELECT
  USING ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY moderation_insert ON "ModerationItem" FOR INSERT
  WITH CHECK ("tenantId" = current_setting('app.tenant_id', true) OR current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY moderation_update ON "ModerationItem" FOR UPDATE
  USING (current_setting('app.is_platform_context', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
CREATE POLICY moderation_delete ON "ModerationItem" FOR DELETE
  USING (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "ModerationItem" TO app_user;

CREATE TABLE "AiSpendDaily" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "amount" DECIMAL(14,6) NOT NULL,
    "alertedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiSpendDaily_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AiSpendDaily_tenantId_vendor_day_key" ON "AiSpendDaily"("tenantId", "vendor", "day");
CREATE INDEX "AiSpendDaily_day_idx" ON "AiSpendDaily"("day");
ALTER TABLE "AiSpendDaily" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AiSpendDaily" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_only ON "AiSpendDaily"
  USING (current_setting('app.is_platform_context', true) = 'true')
  WITH CHECK (current_setting('app.is_platform_context', true) = 'true');
GRANT SELECT, INSERT, UPDATE, DELETE ON "AiSpendDaily" TO app_user;
