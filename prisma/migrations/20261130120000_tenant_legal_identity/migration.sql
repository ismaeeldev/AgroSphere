-- F-1052: the legal name and registered address printed beside the tax ID on invoices and credit notes. Additive, nullable.
ALTER TABLE "Tenant" ADD COLUMN "legalName" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "legalAddress" TEXT;
