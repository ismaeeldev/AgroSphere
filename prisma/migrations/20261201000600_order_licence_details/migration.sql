-- F-214: structured applicator licence fields on the order. Additive.
ALTER TABLE "Order" ADD COLUMN "applicatorLicenceIssuer" TEXT;
ALTER TABLE "Order" ADD COLUMN "applicatorLicenceExpiry" DATE;
