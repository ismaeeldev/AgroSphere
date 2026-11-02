-- AlterEnum
ALTER TYPE "ProductRoleTag" ADD VALUE 'unknown';

-- AlterTable
ALTER TABLE "ProductReview" ADD COLUMN     "hiddenAt" TIMESTAMP(3),
ADD COLUMN     "isFlagged" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Product_tenantId_categoryId_isActive_idx" ON "Product"("tenantId", "categoryId", "isActive");

-- CreateIndex
CREATE INDEX "Product_tenantId_stock_idx" ON "Product"("tenantId", "stock");
