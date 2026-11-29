-- F-239: which disclaimer wording the user acknowledged. Additive; older rows stay NULL.
ALTER TABLE "DiagnosisRequest" ADD COLUMN "disclaimerVersion" TEXT;
