-- Module 17.5 (M2): image dimensions, folder and average colour for the media library, the quality guard and the 17.7 contrast check.
-- Additive and nullable: existing rows and older code are unaffected. RLS on "UploadedAsset" is unchanged (the policy is per row, not per column).
ALTER TABLE "UploadedAsset" ADD COLUMN "width" INTEGER;
ALTER TABLE "UploadedAsset" ADD COLUMN "height" INTEGER;
ALTER TABLE "UploadedAsset" ADD COLUMN "folder" TEXT;
ALTER TABLE "UploadedAsset" ADD COLUMN "avgColor" TEXT;
CREATE INDEX "UploadedAsset_tenantId_createdAt_id_idx" ON "UploadedAsset"("tenantId", "createdAt", "id");
