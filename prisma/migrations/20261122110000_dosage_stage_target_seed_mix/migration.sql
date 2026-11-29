-- SF4 round 2 (Agent D): per-product growth-stage and target (pest / disease / weed / nutrient) rate multipliers, a seed-treatment rate,
-- and tank-mix incompatibilities the STORE entered. All additive; no new table, so the forced tenant_isolation RLS on "ProductDosageConfig"
-- still covers every column. Multipliers are stored as JSON arrays [{ "name": text, "multiplier": 0.1..5 }] (targets add "kind").
ALTER TABLE "ProductDosageConfig" ADD COLUMN "stageMultipliers" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "targetMultipliers" JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE "ProductDosageConfig" ADD COLUMN "seedDosePer100kg" DECIMAL(10,3);
ALTER TABLE "ProductDosageConfig" ADD COLUMN "incompatibleProductIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_stage_array" CHECK (jsonb_typeof("stageMultipliers") = 'array' AND jsonb_array_length("stageMultipliers") <= 12);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_target_array" CHECK (jsonb_typeof("targetMultipliers") = 'array' AND jsonb_array_length("targetMultipliers") <= 20);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_seed_dose_positive" CHECK ("seedDosePer100kg" IS NULL OR "seedDosePer100kg" > 0);
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_incompatible_len" CHECK (cardinality("incompatibleProductIds") <= 30);

-- "seed" joins the application methods.
ALTER TABLE "ProductDosageConfig" DROP CONSTRAINT "dosage_methods_valid";
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_methods_valid" CHECK (cardinality("methods") BETWEEN 1 AND 4 AND "methods" <@ ARRAY['foliar','soil','drip','seed']::TEXT[]);
-- A config that offers seed treatment must carry its seed rate.
ALTER TABLE "ProductDosageConfig" ADD CONSTRAINT "dosage_seed_needs_rate" CHECK (NOT ("methods" @> ARRAY['seed']::TEXT[]) OR "seedDosePer100kg" IS NOT NULL);
