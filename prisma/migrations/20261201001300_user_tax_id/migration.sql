-- F-1053: the buyer tax ID / GST number saved on the customer profile (prefilled at checkout).
ALTER TABLE "User" ADD COLUMN "taxId" TEXT;
