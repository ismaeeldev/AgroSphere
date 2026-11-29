-- F-1314/F-1730: regulatory attributes of a product (active ingredient, formulation, registration number and country). Additive, nullable.
ALTER TABLE "Product" ADD COLUMN "activeIngredient" TEXT;
ALTER TABLE "Product" ADD COLUMN "formulation" TEXT;
ALTER TABLE "Product" ADD COLUMN "registrationNumber" TEXT;
ALTER TABLE "Product" ADD COLUMN "registrationCountry" TEXT;
