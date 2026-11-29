-- F-1378: staff record that an applicator licence was checked (who/when) before a restricted-use order is processed. Additive.
ALTER TABLE "Order" ADD COLUMN "credentialVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "credentialVerifiedByName" TEXT;
