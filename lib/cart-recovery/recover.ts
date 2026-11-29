import { prisma } from "@/lib/prisma";
import { withTenantEmailContext } from "@/lib/demo/order-context";
import { withTenantContext } from "@/lib/auth-db";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { getPaymentReadiness } from "@/lib/checkout/readiness";
import { listUnsubscribeHeaders, marketingUnsubUrl, signMarketingUnsubToken } from "./unsubscribe";

// Module 12.5 (SRS 3.14.7, Standard+) - abandoned-cart recovery.
// Window: a cart is abandoned when its last activity (Cart.updatedAt) is 2h..7d old (SRS gives no
// exact window; constants below are the future tenant-configurable candidates). Max ONE reminder per
// cart per content version: Cart.abandonedReminderSentAt is claimed (conditional UPDATE, claim-then-send)
// and a later cart change moves updatedAt past it, making the cart eligible again.

export const ABANDONED_AFTER_MS = 2 * 3600 * 1000;
export const ABANDONED_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
export const TENANT_BATCH = 100;
const MAX_EMAIL_LINES = 20;
// "Purchased since" rule: ANY order the customer placed after the cart's last activity suppresses the reminder
// (whether or not it contains the same products - they already bought from this store), EXCEPT orders that
// never produced a sale: cancelled, payment_failed, and pending (a pending order is a checkout the customer
// abandoned at the payment step - exactly the abandonment this reminder exists for; a paid order leaves the
// pending state and clears the cart, so a genuinely completed purchase is never mistaken for it).
export const NOT_A_PURCHASE_STATUSES = ["cancelled", "payment_failed", "pending"] as const;

const ROOT_DOMAIN = process.env.ROOT_DOMAIN || "localhost:3000";
function tenantOrigin(subdomain: string): string {
  const scheme = ROOT_DOMAIN.startsWith("localhost") || ROOT_DOMAIN.startsWith("127.") ? "http" : "https";
  return `${scheme}://${subdomain}.${ROOT_DOMAIN}`;
}

export interface RecoverDeps {
  sendEmail: (p: { to: string; subject: string; html: string; headers?: Record<string, string> }) => Promise<unknown>;
  now: () => Date;
}
const defaults: RecoverDeps = { sendEmail: sendEmailOrThrow, now: () => new Date() };

export type CartEmailLine = { name: string; quantity: number; image: string };

export function buildAbandonedCartEmail(p: { tenantName: string; lines: CartEmailLine[]; cartUrl: string; unsubscribeUrl: string }) {
  const rows = p.lines
    .map((l) => {
      const img = /^https:\/\//.test(l.image) ? `<img src="${escapeHtml(l.image)}" alt="" width="56" height="56" style="border-radius:6px;vertical-align:middle;margin-right:8px"/>` : "";
      return `<li style="margin:8px 0">${img}${escapeHtml(l.name)} &times; ${l.quantity}</li>`;
    })
    .join("");
  return {
    subject: "You left something in your cart",
    html: `<div style="font-family:Arial,sans-serif;max-width:560px"><h2>${escapeHtml(p.tenantName)}</h2><p>You left these in your cart:</p><ul style="list-style:none;padding:0">${rows}</ul><p><a href="${escapeHtml(p.cartUrl)}" style="background:#166534;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none">Complete your order</a></p><p style="font-size:12px;color:#666">You are receiving this because you opted in to marketing emails from ${escapeHtml(p.tenantName)}. <a href="${escapeHtml(p.unsubscribeUrl)}">Unsubscribe</a> at any time.</p></div>`,
    headers: listUnsubscribeHeaders(p.unsubscribeUrl), // DEC-4 / RFC 8058
  };
}

function redact(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/[^\s@<>"']+@[^\s@<>"']+/g, "[email]").slice(0, 300);
}

export type RecoverOutcome = { considered: number; sent: number; skippedStale: number; skippedPurchased: number; failed: number };

async function runCartRecoveryForTenantInner(tenantId: string, overrides: Partial<RecoverDeps> = {}): Promise<RecoverOutcome> {
  const deps = { ...defaults, ...overrides };
  const out: RecoverOutcome = { considered: 0, sent: 0, skippedStale: 0, skippedPurchased: 0, failed: 0 };
  const now = deps.now();
  const cutoff = new Date(now.getTime() - ABANDONED_AFTER_MS);
  const oldest = new Date(now.getTime() - ABANDONED_MAX_AGE_MS);

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, subdomain: true, status: true, plan: true, deletedAt: true } });
  if (!tenant || tenant.status !== "active" || tenant.deletedAt || tenant.plan === "startup") return out;
  // SF2: never invite a farmer to "complete your order" in a store that cannot take payments yet (the cart page would only say so).
  // The claim below has not run, so the carts stay eligible and are reminded once the store can accept payment.
  if (!(await getPaymentReadiness(tenantId)).ready) return out;

  // Claim a bounded batch atomically (authenticated, not blocked, has items, in window, not yet reminded for this content).
  const claimed = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<{ id: string; customerId: string; updatedAt: Date }[]>`
      UPDATE "Cart" SET "abandonedReminderSentAt" = ${now}
      WHERE id IN (
        SELECT c.id FROM "Cart" c JOIN "User" u ON u.id = c."customerId"
        WHERE c."tenantId" = ${tenantId} AND c."customerId" IS NOT NULL AND u."isBlocked" = false AND u."emailVerified" IS NOT NULL /* Audit B SD-316/317: never mail an unverified address */
          /* DEC-4: marketing opt-in (signup checkbox) or a confirmed newsletter subscription for the same email; an unsubscribed newsletter row always wins */
          AND (u."marketingOptIn" = true OR EXISTS (SELECT 1 FROM "NewsletterSubscriber" n WHERE n."tenantId" = c."tenantId" AND lower(n.email) = lower(u.email) AND n.status = 'confirmed'))
          AND NOT EXISTS (SELECT 1 FROM "NewsletterSubscriber" n2 WHERE n2."tenantId" = c."tenantId" AND lower(n2.email) = lower(u.email) AND n2.status = 'unsubscribed')
          AND c."updatedAt" < ${cutoff} AND c."updatedAt" > ${oldest}
          AND (c."abandonedReminderSentAt" IS NULL OR c."abandonedReminderSentAt" < c."updatedAt")
          AND (EXISTS (SELECT 1 FROM "CartItem" ci WHERE ci."cartId" = c.id) OR EXISTS (SELECT 1 FROM "BundleCartItem" b WHERE b."cartId" = c.id))
        ORDER BY c."updatedAt" LIMIT ${TENANT_BATCH} FOR UPDATE OF c SKIP LOCKED)
      RETURNING id, "customerId", "updatedAt"`
  );
  out.considered = claimed.length;

  if (claimed.length === 0) return out;

  // ONE tenant-context read for the whole claimed batch (was 1 transaction per cart = N+1 round trips on a
  // remote DB): current cart versions, purchases since, live lines (items + bundles) and recipient emails.
  const ids = claimed.map((c) => c.id);
  const customerIds = [...new Set(claimed.map((c) => c.customerId))];
  const oldestActivity = new Date(Math.min(...claimed.map((c) => c.updatedAt.getTime())));
  const batch = await withTenantContext(tenantId, async (tx) => {
    const [carts, orders, items, bundleLines, users] = await Promise.all([
      tx.cart.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, updatedAt: true } }),
      tx.order.findMany({
        where: { tenantId, customerId: { in: customerIds }, createdAt: { gt: oldestActivity }, status: { notIn: [...NOT_A_PURCHASE_STATUSES] } },
        select: { customerId: true, createdAt: true },
      }),
      // Same staleness rule as removeStaleCartItems: only active, non-archived, in-stock products are listed.
      tx.cartItem.findMany({
        where: { cartId: { in: ids }, product: { isActive: true, archivedAt: null, stock: { gt: 0 } } },
        select: { cartId: true, quantity: true, product: { select: { name: true, images: true } } },
        orderBy: { createdAt: "asc" },
      }),
      // Module 12.3 bundle lines are cart lines too: listed while the bundle is active and every constituent can still be supplied.
      tx.bundleCartItem.findMany({
        where: { cartId: { in: ids }, tenantId, bundle: { isActive: true } },
        select: {
          cartId: true,
          quantity: true,
          bundle: { select: { name: true, image: true, bundleItems: { select: { quantity: true, product: { select: { images: true, stock: true, isActive: true, archivedAt: true } } } } } },
        },
        orderBy: { createdAt: "asc" },
      }),
      tx.user.findMany({ where: { id: { in: customerIds }, tenantId }, select: { id: true, email: true } }),
    ]);
    return { carts, orders, items, bundleLines, users };
  }).catch(async (err) => {
    // Nothing was emailed: hand every claim back so the next hourly run retries these carts.
    try {
      await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "Cart" SET "abandonedReminderSentAt" = NULL WHERE "tenantId" = ${tenantId} AND id = ANY(${ids}::text[]) AND "abandonedReminderSentAt" = ${now}`);
    } catch (releaseErr) {
      console.error("[cart-recovery] batch claim release failed", redact(releaseErr));
    }
    throw err;
  });
  const currentUpdatedAt = new Map(batch.carts.map((c) => [c.id, c.updatedAt.getTime()]));
  const emailOf = new Map(batch.users.map((u) => [u.id, u.email]));
  const linesOf = new Map<string, CartEmailLine[]>();
  const push = (cartId: string, line: CartEmailLine) => {
    const arr = linesOf.get(cartId) ?? [];
    if (arr.length < MAX_EMAIL_LINES) arr.push(line);
    linesOf.set(cartId, arr);
  };
  for (const i of batch.items) push(i.cartId, { name: i.product.name, quantity: i.quantity, image: i.product.images[0] ?? "" });
  for (const b of batch.bundleLines) {
    const sellable = b.bundle.bundleItems.length > 0 && b.bundle.bundleItems.every((c) => c.product.isActive && c.product.archivedAt === null && c.product.stock >= c.quantity);
    if (!sellable) continue;
    push(b.cartId, { name: `${b.bundle.name} (bundle)`, quantity: b.quantity, image: b.bundle.image ?? b.bundle.bundleItems.find((c) => c.product.images[0])?.product.images[0] ?? "" });
  }

  for (const cart of claimed) {
    try {
      // The customer may have come back between the claim and now (cart touched => updatedAt moved): skip, no email.
      if (currentUpdatedAt.get(cart.id) !== cart.updatedAt.getTime()) { out.skippedStale += 1; continue; }
      // "Purchased since": the customer completed an order after this cart's last activity.
      if (batch.orders.some((o) => o.customerId === cart.customerId && o.createdAt > cart.updatedAt)) { out.skippedPurchased += 1; continue; }
      const lines = linesOf.get(cart.id) ?? [];
      const email = emailOf.get(cart.customerId) ?? "";
      if (lines.length === 0 || !email) { out.skippedStale += 1; continue; }
      const origin = tenantOrigin(tenant.subdomain);
      const mail = buildAbandonedCartEmail({ tenantName: tenant.name, cartUrl: `${origin}/cart`, lines, unsubscribeUrl: marketingUnsubUrl(origin, signMarketingUnsubToken(tenantId, cart.customerId)) });
      await deps.sendEmail({ to: email, ...mail });
      out.sent += 1;
    } catch (err) {
      out.failed += 1;
      // Provider errors can echo the recipient address: log a redacted message only.
      console.error("[cart-recovery] failed; releasing claim", redact(err));
      try {
        await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "Cart" SET "abandonedReminderSentAt" = NULL WHERE id = ${cart.id} AND "tenantId" = ${tenantId} AND "abandonedReminderSentAt" = ${now}`);
      } catch (releaseErr) {
        // A failed release must not abort the remaining claimed carts (they would be claimed but never emailed).
        console.error("[cart-recovery] claim release failed", redact(releaseErr));
      }
    }
  }
  return out;
}

export async function listRecoveryTenantIds(): Promise<string[]> {
  const rows = await prisma.tenant.findMany({ where: { status: "active", deletedAt: null, plan: { not: "startup" } }, select: { id: true } });
  return rows.map((r) => r.id);
}

export const runCartRecoveryForTenant = withTenantEmailContext(runCartRecoveryForTenantInner);
