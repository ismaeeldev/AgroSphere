-- Module 11.1: RAG document pipeline columns, cascade FK, and the first-review flag.
ALTER TABLE "Tenant" ADD COLUMN "hasReviewedAiContent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TenantDocument" ADD COLUMN "rejectionReason" TEXT;
ALTER TABLE "TenantDocument" ADD COLUMN "lastProcessedStep" TEXT;
ALTER TABLE "TenantDocument" ADD COLUMN "failureReason" TEXT;
ALTER TABLE "TenantDocument" ADD COLUMN "fileSizeBytes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TenantDocument" ADD CONSTRAINT "TenantDocument_lastProcessedStep_chk"
  CHECK ("lastProcessedStep" IS NULL OR "lastProcessedStep" IN ('extractText','chunkText','embedChunks','storeChunks','moderationScan'));
-- Deleting a document removes its chunks in the same statement (immediate removal from retrieval).
ALTER TABLE "DocumentChunk" DROP CONSTRAINT "DocumentChunk_documentId_fkey";
ALTER TABLE "DocumentChunk" ADD CONSTRAINT "DocumentChunk_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "TenantDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Unique chunk position per document (also makes storeChunks idempotent via ON CONFLICT).
CREATE UNIQUE INDEX "DocumentChunk_documentId_chunkIndex_key" ON "DocumentChunk"("documentId", "chunkIndex");
