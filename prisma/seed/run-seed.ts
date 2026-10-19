// Local-development convenience CLI only — NOT the production code path. Module 5's real
// tenant-approval flow calls seedDefaultCatalog(tenantId) directly from application code; this
// wrapper exists so a developer (or a later module's testing) can quickly populate a test tenant
// without going through the full onboarding flow.
//
// Usage: npm run seed:catalog -- <tenantId>
//   or:  TENANT_ID=<tenantId> npm run seed:catalog

import { seedDefaultCatalog } from "./seed-catalog";
import { prisma } from "../../lib/prisma";

async function main() {
  const tenantId = process.argv[2] ?? process.env.TENANT_ID;
  if (!tenantId) {
    console.error("Usage: npm run seed:catalog -- <tenantId>  (or set TENANT_ID env var)");
    process.exit(1);
  }

  console.log(`Seeding default catalog for tenant ${tenantId}...`);
  await seedDefaultCatalog(tenantId);
  console.log(`Done. 5 categories and their products were created for tenant ${tenantId}.`);
}

main()
  .catch((e) => {
    console.error("Seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
