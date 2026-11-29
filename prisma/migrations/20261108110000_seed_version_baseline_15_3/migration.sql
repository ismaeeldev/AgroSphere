-- Module 15.3 go-live gap: seedDefaultCatalog() refuses to run when no SeedVersion row exists ("insert the initial SeedVersion
-- row before seeding any tenant"), but no migration ever inserted v1 (it was a manual step in the dev database). On a FRESH
-- production database the very first tenant approval, the demo-tenant provisioning and the staging seed would all fail.
-- Idempotent: a database that already has version 1 (dev, staging) is untouched.
INSERT INTO "SeedVersion" ("id", "version") VALUES ('seedversion_baseline_v1', 1) ON CONFLICT ("version") DO NOTHING;
