import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";

// Module 7.1 — the non-theme tenant data the Storefront chrome (navbar wordmark, footer brand +
// "Products" column) renders. Read ONLY after the layout's suspended/deleted access check has
// passed — never for a blocked tenant.

export type StorefrontChromeData = {
  tenantName: string;
  categories: { id: string; name: string }[];
  // Module 9.4 (SRS 3.9.1): tenant-owned support contact; null until the tenant sets it.
  support: { email: string | null; phone: string | null; hours: string | null };
};

const NO_SUPPORT = { email: null, phone: null, hours: null };

const FOOTER_CATEGORY_LIMIT = 4;

async function readChromeData(tenantId: string): Promise<StorefrontChromeData> {
  // Tenant itself carries no RLS policy (it IS the tenancy root — see lib/tenant-cache.ts's own
  // context-free read of the same table); Category is tenant-scoped, so it goes through
  // withTenantContext like every other tenant-scoped read in this project.
  const [tenant, categories] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, supportEmail: true, supportPhone: true, supportHours: true } }),
    withTenantContext(tenantId, (tx) =>
      tx.category.findMany({
        where: { tenantId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: FOOTER_CATEGORY_LIMIT,
      })
    ),
  ]);
  return {
    tenantName: tenant?.name ?? "",
    categories,
    support: tenant ? { email: tenant.supportEmail, phone: tenant.supportPhone, hours: tenant.supportHours } : NO_SUPPORT,
  };
}

// Short revalidate rather than tag-only: Module 6.3's category CRUD routes predate this cache and
// don't call revalidateTag. 60s staleness on a footer link list is acceptable; a tenant RENAME is
// rare and also bounded by this window. Tag exported so a later module can invalidate eagerly.
export function storefrontChromeCacheTag(tenantId: string): string {
  return `storefront-chrome:${tenantId}`;
}

export async function getStorefrontChromeData(tenantId: string): Promise<StorefrontChromeData> {
  try {
    return await unstable_cache(() => readChromeData(tenantId), ["storefront-chrome", tenantId], {
      tags: [storefrontChromeCacheTag(tenantId)],
      revalidate: 60,
    })();
  } catch (err) {
    console.error("[storefront] chrome data read failed; rendering without tenant name/categories", err);
    return { tenantName: "", categories: [], support: NO_SUPPORT };
  }
}

