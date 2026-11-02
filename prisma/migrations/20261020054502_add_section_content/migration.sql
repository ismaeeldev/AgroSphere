-- CreateTable
CREATE TABLE "SectionContent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "pageKey" TEXT NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "headline" TEXT,
    "subheadline" TEXT,
    "body" TEXT,
    "imageUrl" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "publishedAt" TIMESTAMP(3),
    "revisionOf" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SectionContent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SectionContent_tenantId_idx" ON "SectionContent"("tenantId");

-- CreateIndex
CREATE INDEX "SectionContent_pageKey_sectionKey_locale_idx" ON "SectionContent"("pageKey", "sectionKey", "locale");

-- AddForeignKey
ALTER TABLE "SectionContent" ADD CONSTRAINT "SectionContent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
