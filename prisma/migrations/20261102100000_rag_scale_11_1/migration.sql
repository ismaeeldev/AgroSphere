-- Module 11.1 scale hardening: real progress, chunk citation metadata, per-document dedupe,
-- pagination + stuck-document sweeper indexes. The HNSW cosine index on DocumentChunk.embedding
-- already exists (manual migration 001); it is not touched here.
ALTER TABLE "TenantDocument" ADD COLUMN "pagesTotal" INTEGER;
ALTER TABLE "TenantDocument" ADD COLUMN "pagesDone" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TenantDocument" ADD COLUMN "progressAt" TIMESTAMP(3) NOT NULL DEFAULT now();
ALTER TABLE "DocumentChunk" ADD COLUMN "pageStart" INTEGER;
ALTER TABLE "DocumentChunk" ADD COLUMN "pageEnd" INTEGER;
ALTER TABLE "DocumentChunk" ADD COLUMN "sectionTitle" TEXT;
ALTER TABLE "DocumentChunk" ADD COLUMN "contentHash" TEXT;
ALTER TABLE "DocumentChunk" ADD COLUMN "tokenCount" INTEGER;
-- Identical chunks inside one document are stored once (legacy rows have NULL hashes and are exempt).
CREATE UNIQUE INDEX "DocumentChunk_documentId_contentHash_key" ON "DocumentChunk"("documentId", "contentHash") WHERE "contentHash" IS NOT NULL;
CREATE INDEX "TenantDocument_tenantId_createdAt_id_idx" ON "TenantDocument"("tenantId", "createdAt" DESC, "id" DESC);
CREATE INDEX "TenantDocument_status_progressAt_idx" ON "TenantDocument"("status", "progressAt") WHERE "status" = 'processing';
