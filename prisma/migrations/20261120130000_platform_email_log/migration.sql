-- Super Admin audit C: delivery log of every transactional email send (no body, masked recipient). Platform-wide, no tenant RLS.
CREATE TABLE "PlatformEmailLog" (
  "id" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "toMasked" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "errorName" TEXT,
  "providerId" TEXT,
  CONSTRAINT "PlatformEmailLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlatformEmailLog_createdAt_idx" ON "PlatformEmailLog"("createdAt" DESC, "id" DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON "PlatformEmailLog" TO app_user;
