-- F-1379/F-1112: the store's own pesticide/seed dealer licence (number, issuer, expiry). Additive, nullable.
ALTER TABLE "Tenant" ADD COLUMN "dealerLicenceNo" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "dealerLicenceIssuer" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "dealerLicenceExpiry" DATE;
