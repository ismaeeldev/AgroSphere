// Module 15.1 - seeds the SYNTHETIC staging tenants (idempotent). Run against the STAGING database only:
//   NEXT_PUBLIC_IS_STAGING=true STAGING_SEED_PASSWORD=<12+ chars> npx tsx --env-file=<staging env file> scripts/db/seed-staging.mts
//   ... --verify    only lists tenants that are NOT synthetic (must print none in staging)
import { assertStagingSeedAllowed, nonSyntheticTenants, seedStagingTenants } from "@/lib/deploy/staging-seed";

if (process.argv.includes("--verify")) {
  const bad = await nonSyntheticTenants();
  console.log(bad.length ? `NOT synthetic (investigate - real data must never be in staging): ${bad.join(", ")}` : "OK: only synthetic stg-* (and the demo) tenants exist.");
  process.exit(bad.length ? 1 : 0);
}
assertStagingSeedAllowed(process.env);
const real = await nonSyntheticTenants();
if (real.length) {
  console.error(`Refusing: this database holds non-synthetic tenants (${real.length}); it does not look like a staging database. Wrong DATABASE_URL?`);
  process.exit(1);
}
const r = await seedStagingTenants({ password: process.env.STAGING_SEED_PASSWORD as string });
console.log(JSON.stringify(r));
process.exit(0);
