import { dealerLicenceLine, storeRegistrationLine } from "@/lib/store-policies/dealer-licence";
import { revalidateTag, unstable_cache } from "next/cache";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { isEditModeFor } from "@/lib/cms/edit-mode";

// Module 7.1 — the non-theme tenant data the Storefront chrome (navbar wordmark, footer brand +
// "Products" column) renders. Read ONLY after the layout's suspended/deleted access check has
// passed — never for a blocked tenant.

export type StorefrontCategory = {
  id: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  image?: string | null;
};

export type StorefrontChromeData = {
  tenantName: string;
  categories: StorefrontCategory[];
  // Module 9.4 (SRS 3.9.1): tenant-owned support contact; null until the tenant sets it.
  support: { email: string | null; phone: string | null; hours: string | null };
  /** F-1112: the dealer licence line for the footer (null when the store has not entered one). */
  dealerLicence: string | null;
  /** F-2770: business registration number and tax ID line for the footer (null when neither is on file). */
  registrationLine: string | null;
};

const NO_SUPPORT = { email: null, phone: null, hours: null };

const FOOTER_CATEGORY_LIMIT = 12; // navbar mega menu shows all; the footer slices the first 4

async function readChromeData(tenantId: string): Promise<StorefrontChromeData> {
  // Tenant itself carries no RLS policy (it IS the tenancy root — see lib/tenant-cache.ts's own
  // context-free read of the same table); Category is tenant-scoped, so it goes through
  // withTenantContext like every other tenant-scoped read in this project.
  const [tenant, categories] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, supportEmail: true, supportPhone: true, supportHours: true, dealerLicenceNo: true, dealerLicenceIssuer: true, dealerLicenceExpiry: true, businessRegistrationNumber: true, taxId: true } }),
    withTenantContext(tenantId, (tx) =>
      tx.category.findMany({
        // SF-B audit: only categories a farmer can actually shop (same rule as the catalog chips); an empty or all-inactive
        // category must not be a footer link that lands on "no products".
        where: { tenantId, products: { some: { tenantId, isActive: true, archivedAt: null } } },
        select: { id: true, name: true, description: true, icon: true, image: true },
        orderBy: { name: "asc" },
        take: FOOTER_CATEGORY_LIMIT,
      })
    ),
  ]);
  return {
    tenantName: tenant?.name ?? "",
    categories,
    support: tenant ? { email: tenant.supportEmail, phone: tenant.supportPhone, hours: tenant.supportHours } : NO_SUPPORT,
    dealerLicence: tenant ? dealerLicenceLine({ no: tenant.dealerLicenceNo, issuer: tenant.dealerLicenceIssuer, expiry: tenant.dealerLicenceExpiry }) : null,
    registrationLine: tenant ? storeRegistrationLine({ registrationNumber: tenant.businessRegistrationNumber, taxId: tenant.taxId }) : null,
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
    if (await isEditModeFor(tenantId)) return await readChromeData(tenantId); // editor canvas: fresh, uncached (17.3 step 2)
    return await unstable_cache(() => readChromeData(tenantId), ["storefront-chrome", tenantId], {
      tags: [storefrontChromeCacheTag(tenantId)],
      revalidate: 60,
    })();
  } catch (err) {
    console.error("[storefront] chrome data read failed; rendering without tenant name/categories", err);
    return { tenantName: "", categories: [], support: NO_SUPPORT, dealerLicence: null, registrationLine: null };
  }
}


/**
 * SF-B audit: the footer category list used to lag a dashboard edit by up to the 60 s cache window ("I renamed / hid a category and the
 * storefront still shows the old one"). Wrap a dashboard category/product write handler: after a successful (2xx) write the chrome cache
 * of that tenant is expired so the very next storefront render is fresh. Never throws (revalidateTag needs the Next runtime).
 */
export function withStorefrontChromeRefresh<A extends unknown[], R extends Response>(
  handler: (req: NextRequest, ...args: A) => Promise<R>
): (req: NextRequest, ...args: A) => Promise<R> {
  return async (req, ...args) => {
    const res = await handler(req, ...args);
    if (res.status < 300) {
      const tenantId = req.headers.get("x-tenant-id");
      if (tenantId) {
        try {
          revalidateTag(storefrontChromeCacheTag(tenantId), { expire: 0 });
        } catch {
          /* outside the Next runtime (tests / scripts): the 60 s revalidate still applies */
        }
      }
    }
    return res;
  };
}
