-- Module 5.4: impersonation "tokens" are Session rows, not a parallel JWT system.
ALTER TABLE "Session" ADD COLUMN "isImpersonation" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Session" ADD COLUMN "impersonationSessionId" TEXT;
ALTER TABLE "Session" ADD COLUMN "impersonationTenantId" TEXT;

CREATE INDEX "Session_impersonationSessionId_idx" ON "Session"("impersonationSessionId");

ALTER TABLE "Session" ADD CONSTRAINT "Session_impersonationSessionId_fkey"
  FOREIGN KEY ("impersonationSessionId") REFERENCES "ImpersonationSession"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
