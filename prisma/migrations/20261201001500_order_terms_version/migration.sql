-- F-1079: which Terms/Privacy versions the buyer was under, and when they placed the order.
ALTER TABLE "Order" ADD COLUMN "termsVersion" TEXT, ADD COLUMN "termsAcceptedAt" TIMESTAMP(3);
