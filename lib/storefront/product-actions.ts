import { Prisma, type ProductRoleTag } from "@prisma/client";
import { z } from "zod";
import { withTenantContext } from "@/lib/auth-db";
import { requirePlan } from "@/lib/guards/require-plan";
import { VISIBLE_PRODUCT } from "@/lib/storefront/home-catalog";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { BACK_IN_STOCK_UPGRADE_MESSAGE } from "@/lib/storefront/catalog-copy";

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
      category: { select: { name: true } },
    },
  });
  if (!product) return unavailable;
  // SRS 3.3.2: a restricted_use product is only sellable with its approved label on file. The
  // dashboard enforces this on activation; this is the storefront-side backstop.
  if (product.regulatoryClass === "restricted_use" && !safeImageUrl(product.approvedLabelUrl)) return unavailable;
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
  | {
      ok: false;
      error: "plan_upgrade_required" | "invalid_email" | "not_available" | "in_stock" | "rate_limited";
      message: string;
    };


const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/**
 * SRS 3.14.8 (Standard+) opt-in capture. The plan gate is enforced HERE, server-side, with Module
 * 3.3's boolean `requirePlan(tenantId, "standard")` (the same pattern Module 6.6 uses for its
 * in-page plan-gated sections) — so a Startup-tier store's farmer who bypasses the client-side
 * gate (e.g. a direct server-action call) is still rejected and no row is written.
 *
 * Identity: a logged-in customer is recorded by customerId (email left null — the notification
 * job reads it from User at send time); a guest must supply an email. A repeat opt-in for the same
 * product + identity is a no-op success (DB partial unique indexes), never a duplicate row.
 *
 * Does NOT send anything — the stock-watch trigger and notification job are SRS 3.14.8's own module.
 */
export async function createBackInStockRequest(
  tenantId: string,
  input: { productId: unknown; customerId: string | null; email: unknown }
): Promise<BackInStockResult> {
  if (!(await requirePlan(tenantId, "standard"))) {
    return { ok: false, error: "plan_upgrade_required", message: BACK_IN_STOCK_UPGRADE_MESSAGE };
  }

  const { productId, customerId } = input;
  if (typeof productId !== "string" || productId.length === 0 || productId.length > MAX_ID_LENGTH) {
    return { ok: false, error: "not_available", message: "This product is no longer available." };
  }

  let email: string | null = null;
  if (!customerId) {
    const parsed = emailSchema.safeParse(input.email);
    if (!parsed.success) return { ok: false, error: "invalid_email", message: "Enter a valid email address." };
    email = parsed.data;
  }

  const precheck = await withTenantContext(tenantId, async (tx): Promise<BackInStockResult | null> => {
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId, ...VISIBLE_PRODUCT },
      select: { stock: true },
    });
    if (!product) return { ok: false, error: "not_available", message: "This product is no longer available." };
    if (product.stock > 0) {
      return { ok: false, error: "in_stock", message: "Good news — this product is back in stock. Refresh to order it." };
    }
    const existing = await tx.backInStockRequest.findFirst({
      where: customerId
        ? { tenantId, productId, customerId }
        : { tenantId, productId, customerId: null, email: { equals: email!, mode: "insensitive" } },
      select: { id: true },
    });
    return existing ? { ok: true, alreadyRequested: true } : null;
  });
  if (precheck) return precheck;

  // The insert runs in its OWN transaction so that a unique-index violation (two near-simultaneous
  // opt-ins racing past the read above) can be caught cleanly — a P2002 inside the read
  // transaction would leave it aborted. The partial unique indexes are the real dedupe guarantee.
  try {
    await withTenantContext(tenantId, (tx) => tx.backInStockRequest.create({ data: { tenantId, productId, customerId, email } }));
    return { ok: true, alreadyRequested: false };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: true, alreadyRequested: true };
    }
    throw err;
  }
}
