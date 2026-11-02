-- CreateTable
CREATE TABLE "TenantApplicationDraft" (
    "id" TEXT NOT NULL,
    "draftToken" TEXT NOT NULL,
    "companyName" TEXT,
    "desiredSubdomain" TEXT,
    "ownerName" TEXT,
    "ownerEmail" TEXT,
    "businessCategory" TEXT,
    "businessRegistrationNumber" TEXT,
    "regulatoryDeclaration" BOOLEAN,
    "selectedPlan" "PlanTier",
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantApplicationDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TenantApplicationDraft_draftToken_key" ON "TenantApplicationDraft"("draftToken");

-- CreateIndex
CREATE INDEX "TenantApplicationDraft_draftToken_idx" ON "TenantApplicationDraft"("draftToken");

-- CreateIndex
CREATE INDEX "TenantApplicationDraft_lastActivityAt_idx" ON "TenantApplicationDraft"("lastActivityAt");

-- CreateIndex
CREATE INDEX "TenantApplicationDraft_ownerEmail_idx" ON "TenantApplicationDraft"("ownerEmail");
