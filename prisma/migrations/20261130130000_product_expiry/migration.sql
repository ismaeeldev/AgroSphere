-- F-1000/F-1300: optional best-before date and lot number of the stock on hand. Past the date the product is not sellable. Additive, nullable.
ALTER TABLE "Product" ADD COLUMN "stockExpiryDate" DATE;
ALTER TABLE "Product" ADD COLUMN "lotNumber" TEXT;
