// Unit test for the staging seed guard (offline, no DB access). Run: npx tsx tests/infra-ops/staging-seed-guard.test.mts
import { assertStagingSeedAllowed, databaseLooksLikeProduction, normalizeDbHost } from "@/lib/deploy/staging-seed";

let failed = 0;
const ok = (name: string, cond: boolean) => { if (!cond) failed++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); };
const base = { NEXT_PUBLIC_IS_STAGING: "true", STAGING_SEED_PASSWORD: "x".repeat(14), DATABASE_URL: "postgresql://u:p@ep-stg-1-pooler.eu-west.aws.neon.tech/neondb" };
const refuses = (env: Record<string, string | undefined>) => { try { assertStagingSeedAllowed(env); return null; } catch (e) { return (e as Error).message; } };

ok("clean staging env allowed", refuses(base) === null);
ok("no DATABASE_URL does not crash the pure guard", refuses({ ...base, DATABASE_URL: undefined }) === null);
ok("not staging refused", refuses({ ...base, NEXT_PUBLIC_IS_STAGING: undefined }) !== null);
ok("live key refused", refuses({ ...base, STRIPE_SECRET_KEY: "sk_live_x" }) !== null);
ok("STRIPE_ALLOW_LIVE refused", refuses({ ...base, STRIPE_ALLOW_LIVE: "true" }) !== null);
ok("short password refused", refuses({ ...base, STAGING_SEED_PASSWORD: "short" }) !== null);
ok("normalize strips -pooler and case", normalizeDbHost("postgresql://u:p@EP-Abc-1-pooler.x.neon.tech/db") === "ep-abc-1.x.neon.tech");
const prodUrl = "postgresql://u:p@ep-abc-1-pooler.eu.aws.neon.tech/neondb";
ok("recorded prod host (direct form) refuses pooled URL", /PRODUCTION_DATABASE_HOST/.test(refuses({ ...base, DATABASE_URL: prodUrl, PRODUCTION_DATABASE_HOST: "ep-abc-1.eu.aws.neon.tech" }) ?? ""));
ok("recorded prod host list (comma) matches 2nd entry", refuses({ ...base, DATABASE_URL: prodUrl, PRODUCTION_DATABASE_HOST: "other.host, EP-ABC-1.eu.aws.neon.tech" }) !== null);
ok("different recorded host does not block", refuses({ ...base, DATABASE_URL: prodUrl, PRODUCTION_DATABASE_HOST: "ep-zzz.eu.aws.neon.tech" }) === null);
ok("host containing prod refused", refuses({ ...base, DATABASE_URL: "postgresql://u:p@db-production.example.com/app" }) !== null);
ok("db name containing prod refused", refuses({ ...base, DATABASE_URL: "postgresql://u:p@h.example.com/agrosphere_prod" }) !== null);
ok("prod word with staging marker allowed", databaseLooksLikeProduction({ DATABASE_URL: "postgresql://u:p@h.example.com/prod_copy_staging" }) === null);
ok("message never echoes the URL or credentials", !/u:p@|neon\.tech/.test(refuses({ ...base, DATABASE_URL: prodUrl, PRODUCTION_DATABASE_HOST: "ep-abc-1.eu.aws.neon.tech" }) ?? ""));
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
