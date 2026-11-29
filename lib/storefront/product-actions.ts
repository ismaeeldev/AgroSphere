import { isStockExpired } from "@/lib/products/expiry";
import { dealerLicenceExpired } from "@/lib/store-policies/dealer-licence";
import { Prisma, type ProductRoleTag } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { VISIBLE_PRODUCT } from "@/lib/storefront/home-catalog";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { requestStockWatch } from "@/lib/stock-watch/stock-watch";

// Module 7.3 — the server-side cores behind the catalog/detail page's two mutating controls.
// app/(storefront)/products/actions.ts is the thin "use server" layer that resolves the tenant
// (from the request's subdomain), the customer session and the client IP, then calls these. Kept
// separate so the authoritative checks live in ONE place that cannot be skipped by any caller,
// and can be exercised directly in tests.
//
// Neither function trusts anything the client rendered: product visibility, stock, and the plan
// tier are all re-read from the database at the moment of the call.

const MAX_ID_LENGTH = 64;

export type CartProductSnapshot = {
  id: string;
  name: string;
  price: number;
  image: string;
  category: string;
  roleTag: ProductRoleTag | null;
};

export type AddToCartResult =
  | { ok: true; item: CartProductSnapshot }
  | { ok: false; error: "not_available" | "out_of_stock"; message: string };

/**
 * Re-verifies, at the moment the farmer clicks Add to Cart, that the product is still this
 * tenant's, still `isActive`, still not archived, still in stock, and (if restricted_use) still has
 * its approved label document. A product archived/deactivated after the page was rendered (a stale
 * tab) is refused here — the page's page-load-time state is never trusted.
 *
 * Module 7.4: this is the validation half of add-to-cart. lib/cart/cart.ts's persisted
 * `addToCart` runs the SAME check (validateProductForCartTx) inside its own write transaction, so
 * the validation and the CartItem write share one tenant-context transaction.
 */
export async function validateProductForCart(tenantId: string, productId: unknown): Promise<AddToCartResult> {
  const result = await withTenantContext(tenantId, (tx) => validateProductForCartTx(tx, tenantId, productId));
  if (!result.ok) return result;
  return { ok: true, item: result.item };
}

/**
 * The transaction-injected core of validateProductForCart (Module 6.4/6.5's injected-`tx`
 * convention). Also returns the CURRENT stock, which lib/cart/cart.ts's addToCart caps against.
 * The caller must already be inside withTenantContext(tenantId, ...).
 */
export async function validateProductForCartTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productId: unknown
): Promise<(AddToCartResult & { ok: false }) | { ok: true; item: CartProductSnapshot; stock: number }> {
  const unavailable = {
    ok: false as const,
    error: "not_available" as const,
    message: "This product is no longer available.",
  };
  if (typeof productId !== "string" || productId.length === 0 || productId.length > MAX_ID_LENGTH) return unavailable;

  const product = await tx.product.findFirst({
    where: { id: productId, tenantId, ...VISIBLE_PRODUCT },
    select: {
      id: true,
      name: true,
      price: true,
      images: true,
      stock: true,
      roleTag: true,
      regulatoryClass: true,
      approvedLabelUrl: true,
      stockExpiryDate: true,
      category: { select: { name: true } },
    },
  });
  if (!product) return unavailable;
  // SRS 3.3.2: a restricted_use product is only sellable with its approved label on file. The
  // dashboard enforces this on activation; this is the storefront-side backstop.
  if (product.regulatoryClass === "restricted_use" && !safeImageUrl(product.approvedLabelUrl)) return unavailable;
  if (isStockExpired(product.stockExpiryDate)) return unavailable; // F-1000
  if (product.regulatoryClass === "restricted_use") {
    const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { dealerLicenceExpiry: true } });
    if (dealerLicenceExpired(t?.dealerLicenceExpiry)) return unavailable; // F-1379: expired dealer licence stops restricted-use sales
  }
  if (product.stock <= 0) {
    return { ok: false, error: "out_of_stock", message: `${product.name} is out of stock.` };
  }
  return {
    ok: true,
    stock: product.stock,
    item: {
      id: product.id,
      name: product.name,
      price: Number(product.price),
      image: safeImageUrl(product.images[0]) ?? "",
      category: product.category.name,
      roleTag: product.roleTag,
    },
  };
}

export type BackInStockResult =
  | { ok: true; alreadyRequested: boolean }
  | { ok: false; error: "plan_upgrade_required" | "not_available" | "in_stock" | "rate_limited" | "cap_reached"; message: string };

/**
 * Module 12.5: SRS 3.14.8 opt-in now lives in lib/stock-watch (account-only, Standard+). Kept as a thin
 * adapter so the 7.3 action/component API is unchanged.
 */
export async function createBackInStockRequest(tenantId: string, input: { productId: unknown; customerId: string }): Promise<BackInStockResult> {
  const r = await requestStockWatch(tenantId, input.customerId, input.productId);
  if (!r.ok) return r;
  return { ok: true, alreadyRequested: !!r.alreadyWatching };
}
