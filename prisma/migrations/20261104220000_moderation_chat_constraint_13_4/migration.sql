-- Module 13.4: a chat_response item may outlive its ChatMessage (FK is now ON DELETE SET NULL) as long as it keeps its snapshot.
ALTER TABLE "ModerationItem" DROP CONSTRAINT IF EXISTS "ModerationItem_subject_matches_type";
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_subject_matches_type" CHECK (
  ("contentType" = 'document' AND "documentId" IS NOT NULL AND "chatMessageId" IS NULL AND "caseStudyId" IS NULL) OR
  ("contentType" = 'chat_response' AND ("chatMessageId" IS NOT NULL OR "contentSnapshot" IS NOT NULL) AND "documentId" IS NULL AND "caseStudyId" IS NULL) OR
  ("contentType" = 'case_study' AND "caseStudyId" IS NOT NULL AND "documentId" IS NULL AND "chatMessageId" IS NULL));
