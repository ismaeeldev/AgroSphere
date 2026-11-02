// Module 7.2 — backfills the Storefront Home page's default SectionContent rows for tenants that
// were approved before lib/tenant-content-seed.ts seeded the complete row set (they have only the
// original `home/hero` row). Inserts missing sections only — never overwrites a tenant's existing
// content. It runs OUTSIDE the Next.js server runtime, so it cannot call revalidateTag: a tenant
// whose partial row set is already in Next's Data Cache shows the new sections once the
// HOME_CONTENT_REVALIDATE_SECONDS safety net lapses (lib/storefront/home-content.ts), or at once
// after a server restart with `.next/cache` cleared. (A tenant with NO rows is never cached.)
//
// Only ALREADY-APPROVED tenants (active / suspended) are backfilled: a `pending` tenant gets its
// rows from the approve route's own seedDefaultTenantContent, whose createMany would hit the
// section_content_published_unique index (and roll the whole approval back) if rows pre-existed.
//
// Usage: npm run seed:home-content              (every approved, non-deleted tenant)
//        npm run seed:home-content -- <tenantId> (one approved tenant)

import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { backfillDefaultTenantContent } from "../../lib/tenant-content-seed";

async function main() {
  const only = process.argv[2];
  const tenants = await prisma.tenant.findMany({
    where: { status: { in: ["active", "suspended"] }, ...(only ? { id: only } : { deletedAt: null }) },
    select: { id: true, subdomain: true },
  });
  for (const t of tenants) {
    const inserted = await withTenantContext(t.id, (tx) => backfillDefaultTenantContent(tx, t.id));
    console.log(`${t.subdomain}: ${inserted.length ? `inserted ${inserted.join(", ")}` : "already complete"}`);
  }
}

main()
  .catch((e) => {
    console.error("Backfill failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
