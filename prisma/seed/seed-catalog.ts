import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { readMasterSeed, applyCatalogOverrides } from "../../lib/platform-settings/seeds";

type Tx = Prisma.TransactionClient;

async function getLatestSeedVersion(tx: Tx): Promise<number> {
  const latest = await tx.seedVersion.findFirst({ orderBy: { version: "desc" } });
  if (!latest) {
    throw new Error("No SeedVersion rows exist — insert the initial SeedVersion row before seeding any tenant.");
  }
  return latest.version;
}

/** Optional deterministic id factories (Module 15.4: the demo tenant's daily reset must recreate the SAME ids so product links stay valid). */
export interface SeedIdFactory { category?: (name: string) => string; product?: (sku: string, name: string) => string }

async function runSeed(tx: Tx, tenantId: string, seedVersion?: number, ids?: SeedIdFactory): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;

  const existing = await tx.category.findFirst({ where: { tenantId, seedVersion: { not: null } } });
  if (existing) {
    throw new Error(
      `Tenant ${tenantId} already has seeded categories (seedVersion ${existing.seedVersion}) — refusing to seed again. ` +
        `seedDefaultCatalog is called exactly once per tenant approval; calling it twice would create duplicate categories.`
    );
  }

  const version = seedVersion ?? (await getLatestSeedVersion(tx));

  // Module 13.3: the master Default Content Seed (platform_owner-editable) overrides the built-in defaults for NEW tenants only.
  const master = await readMasterSeed(tx);
  const { categories: DEFAULT_CATEGORIES, products: DEFAULT_PRODUCTS } = applyCatalogOverrides(master.catalog);

  const categoryIdByName = new Map<string, string>();
  for (const cat of DEFAULT_CATEGORIES) {
    const created = await tx.category.create({
      data: {
        ...(ids?.category ? { id: ids.category(cat.name) } : {}),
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
        ...(ids?.product ? { id: ids.product(prod.sku, prod.name) } : {}),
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
}

// Seeds the default catalog (5 categories + their products) for a tenant. Scoped entirely to
// `tenantId`, run atomically so a partial failure never leaves a tenant with an incomplete
// catalog (SRS 2.5.3's "own independent, fully-editable copy" requirement — this never
// shares/references rows across tenants).
//
// RLS write-path: this function may be called from a platform-context flow (Module 5's
// tenant-approval) that has NOT set app.tenant_id for this specific tenant yet — it is acting ON
// BEHALF OF a new tenant, not as that tenant's own staff session. set_config() (NOT
// `SET LOCAL ... = ${x}`, which does not accept a bind parameter — see Module 2.6's finding) is
// the first statement run, so the INSERTs below satisfy the tenant_isolation policy's WITH CHECK
// regardless of the caller's own session context.
//
// Injectable `tx`: Module 5.2's tenant-approval route calls this WITHIN its own outer
// withPlatformContext transaction (owner-User creation + catalog seed + AuditLog write must all
// commit or roll back together) — calling prisma.$transaction() internally here, as this
// function originally did, would silently open a SEPARATE connection/transaction that can't
// nest inside the caller's, breaking the atomicity SRS 2.2.1's approval sequence requires. When
// no `tx` is passed (e.g. prisma/seed/run-seed.ts's standalone CLI usage), this function opens
// its own top-level transaction exactly as before — existing callers are unaffected.
export async function seedDefaultCatalog(tenantId: string, seedVersion?: number, tx?: Tx, ids?: SeedIdFactory): Promise<void> {
  if (tx) {
    await runSeed(tx, tenantId, seedVersion, ids);
    return;
  }
  await prisma.$transaction(
    (innerTx) => runSeed(innerTx, tenantId, seedVersion, ids),
    { timeout: 30_000 } // default 5000ms is too tight for ~15 sequential inserts over a real
    // network round-trip to Neon — confirmed directly: the first attempt at this sub-module's
    // own rollback-retest hit "A query cannot be executed on an expired transaction" at 5000ms.
  );
}
