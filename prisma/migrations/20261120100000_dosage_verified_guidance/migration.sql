-- SF4 (Agent D): verified dose guidance. The storefront dose calculator refuses to print a dose unless the store has marked the
-- product's guidance as verified against the label (source + date + a label maximum). Additive, all nullable or defaulted.
-- No new table, so the existing FORCED tenant_isolation RLS policy on "ProductDosageConfig" already covers the new columns.
-- Existing rows stay UNVERIFIED (guidanceVerifiedAt NULL) on purpose: nobody has confirmed them against a label yet.
ALTER TABLE "ProductDosageConfig" ADD COLUMN "maxDoseValue" DECIMAL(10,3);
ALTER TABLE "ProductDosageConfig" ADD COLUMN "maxApplicationsPerSeason" INTEGER;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "reentryHours" INTEGER;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "mixingNotes" TEXT;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "storageNotes" TEXT;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "restrictedUse" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "methods" TEXT[] NOT NULL DEFAULT ARRAY['foliar']::TEXT[];
ALTER TABLE "ProductDosageConfig" ADD COLUMN "guidanceSource" TEXT;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "guidanceVersion" TEXT;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "guidanceVerifiedAt" TIMESTAMP(3);

ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_max_dose_positive" CHECK ("maxDoseValue" IS NULL OR "maxDoseValue" > 0);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_max_dose_ge_base" CHECK ("maxDoseValue" IS NULL OR "maxDoseValue" >= "baseDoseValue");
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_max_applications_range" CHECK ("maxApplicationsPerSeason" IS NULL OR ("maxApplicationsPerSeason" BETWEEN 1 AND 24));
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_reentry_range" CHECK ("reentryHours" IS NULL OR ("reentryHours" BETWEEN 0 AND 720));
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_mixing_len" CHECK ("mixingNotes" IS NULL OR char_length("mixingNotes") <= 500);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_storage_len" CHECK ("storageNotes" IS NULL OR char_length("storageNotes") <= 500);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_methods_valid" CHECK (cardinality("methods") BETWEEN 1 AND 3 AND "methods" <@ ARRAY['foliar','soil','drip']::TEXT[]);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_source_len" CHECK ("guidanceSource" IS NULL OR char_length("guidanceSource") <= 200);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_version_len" CHECK ("guidanceVersion" IS NULL OR char_length("guidanceVersion") <= 60);
-- A verified config must name its source and carry the label maximum the calculator caps at.
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_verified_complete" CHECK ("guidanceVerifiedAt" IS NULL OR ("guidanceSource" IS NOT NULL AND char_length(btrim("guidanceSource")) > 0 AND "maxDoseValue" IS NOT NULL));
