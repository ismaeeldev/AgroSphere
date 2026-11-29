-- F-433: per-device session list (browser/OS label, masked IP, last seen). Additive; existing rows stay NULL ("Unknown device").
ALTER TABLE "Session" ADD COLUMN "deviceLabel" TEXT, ADD COLUMN "ipMasked" TEXT, ADD COLUMN "lastSeenAt" TIMESTAMP(3), ADD COLUMN "createdAt" TIMESTAMP(3);
