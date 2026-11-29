-- SF3: optional application guidance on a product's dosage config, so the storefront dose calculator can show packs to buy,
-- dose per spray tank, number of sprays, re-spray interval, pre-harvest interval and PPE notes. Additive, all nullable.
ALTER TABLE "ProductDosageConfig" ADD COLUMN "packSizeValue" DECIMAL(10,3);
ALTER TABLE "ProductDosageConfig" ADD COLUMN "waterLitersPerAcre" DECIMAL(7,1);
ALTER TABLE "ProductDosageConfig" ADD COLUMN "sprayCount" INTEGER;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "sprayIntervalDays" INTEGER;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "preHarvestDays" INTEGER;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "ppeNotes" TEXT;

ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_pack_size_positive" CHECK ("packSizeValue" IS NULL OR "packSizeValue" > 0);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_water_positive" CHECK ("waterLitersPerAcre" IS NULL OR ("waterLitersPerAcre" > 0 AND "waterLitersPerAcre" <= 5000));
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_spray_count_range" CHECK ("sprayCount" IS NULL OR ("sprayCount" BETWEEN 1 AND 12));
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_spray_interval_range" CHECK ("sprayIntervalDays" IS NULL OR ("sprayIntervalDays" BETWEEN 1 AND 90));
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_preharvest_range" CHECK ("preHarvestDays" IS NULL OR ("preHarvestDays" BETWEEN 0 AND 365));
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_ppe_length" CHECK ("ppeNotes" IS NULL OR char_length("ppeNotes") <= 300);
