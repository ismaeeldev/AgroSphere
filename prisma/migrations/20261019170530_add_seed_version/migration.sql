-- AlterTable
ALTER TABLE "Category" ADD COLUMN     "seedVersion" INTEGER;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "seedVersion" INTEGER;

-- CreateTable
CREATE TABLE "SeedVersion" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeedVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SeedVersion_version_key" ON "SeedVersion"("version");
