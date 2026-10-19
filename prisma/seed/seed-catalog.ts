import { prisma } from "../../lib/prisma";
import { DEFAULT_CATEGORIES, DEFAULT_PRODUCTS } from "./default-catalog";

async function getLatestSeedVersion(): Promise<number> {
  const latest = await prisma.seedVersion.findFirst({ orderBy: { version: "desc" } });
  if (!latest) {
    throw new Error("No SeedVersion rows exist — insert the initial SeedVersion row before seeding any tenant.");
  }
  return latest.version;
}

// Seeds the default catalog (5 categories + their products) for a tenant. Scoped entirely to
// `tenantId`, run as a single $transaction so a partial failure never leaves a tenant with an
// incomplete catalog (SRS 2.5.3's "own independent, fully-editable copy" requirement — this never
// shares/references rows across tenants).
//
// RLS write-path: this function may be called from a platform-context flow (Module 5's
// tenant-approval) that has NOT set app.tenant_id for this specific tenant yet — it is acting ON
// BEHALF OF a new tenant, not as that tenant's own staff session. The $transaction's first
// statement sets app.tenant_id itself via set_config() (NOT `SET LOCAL ... = ${x}`, which does
// not accept a bind parameter — see Module 2.6's finding), so the INSERTs below satisfy the
// tenant_isolation policy's WITH CHECK regardless of the caller's own session context.
export async function seedDefaultCatalog(tenantId: string, seedVersion?: number): Promise<void> {
  const version = seedVersion ?? (await getLatestSeedVersion());

  const existing = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return tx.category.findFirst({ where: { tenantId, seedVersion: { not: null } } });
  });
  if (existing) {
    throw new Error(
      `Tenant ${tenantId} already has seeded categories (seedVersion ${existing.seedVersion}) — refusing to seed again. ` +
        `seedDefaultCatalog is called exactly once per tenant approval; calling it twice would create duplicate categories.`
    );
  }

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;

      const categoryIdByName = new Map<string, string>();
      for (const cat of DEFAULT_CATEGORIES) {
        const created = await tx.category.create({
          data: {
            tenantId,
            name: cat.name,
            description: cat.description,
            icon: cat.icon,
            seedVersion: version,
          },
        });
        categoryIdByName.set(cat.name, created.id);
      }

      for (const prod of DEFAULT_PRODUCTS) {
        const categoryId = categoryIdByName.get(prod.categoryName);
        if (!categoryId) {
          throw new Error(`Seed data error: product "${prod.name}" references unknown category "${prod.categoryName}"`);
        }
        await tx.product.create({
          data: {
            tenantId,
            categoryId,
            name: prod.name,
            description: prod.description,
            price: prod.price,
            sku: prod.sku,
            roleTag: prod.roleTag,
            stock: prod.stock,
            rating: prod.rating,
            images: prod.images,
            seedVersion: version,
          },
        });
      }
    },
    { timeout: 30_000 } // default 5000ms is too tight for ~15 sequential inserts over a real
    // network round-trip to Neon — confirmed directly: the first attempt at this sub-module's
    // own rollback-retest hit "A query cannot be executed on an expired transaction" at 5000ms.
  );
}
