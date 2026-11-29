import { prisma } from "@/lib/prisma";
import { withTenantEmailContext } from "@/lib/demo/order-context";
import { withTenantContext } from "@/lib/auth-db";
import { requirePlan } from "@/lib/guards/require-plan";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";
import { signStockWatchToken } from "@/lib/stock-watch/token";

// Module 12.5 - back-in-stock fan-out. CLAIM-THEN-SEND: each batch is claimed with a conditional
// UPDATE (notifiedAt IS NULL ... FOR UPDATE SKIP LOCKED ... RETURNING) and only claimed rows are
// emailed, so retries / concurrent passes / duplicate signals never double-notify. A failed send
// releases that row's claim (notifiedAt = NULL) so the retry can pick it up. Blocked customers are
// never claimed. A per-tenant daily send cap bounds volume.

export const NOTIFY_BATCH_SIZE = 50;
export const TENANT_DAILY_SEND_CAP = 1000;

const ROOT_DOMAIN = process.env.ROOT_DOMAIN || "localhost:3000";
function tenantOrigin(subdomain: string): string {
  const scheme = ROOT_DOMAIN.startsWith("localhost") || ROOT_DOMAIN.startsWith("127.") ? "http" : "https";
  return `${scheme}://${subdomain}.${ROOT_DOMAIN}`;
}

export interface NotifyDeps {
  sendEmail: (p: { to: string; subject: string; html: string }) => Promise<unknown>;
  /** test hook: throw/observe between claim and send */
  batchSize?: number;
  dailyCap?: number;
}
const defaultDeps: NotifyDeps = { sendEmail: sendEmailOrThrow };

/** Header-safe: no CR/LF/U+2028/9 (header injection), bounded length. */
export function singleLine(v: string): string {
  return v.replace(/[\r\n\u2028\u2029]+/g, " ").slice(0, 150);
}

export function buildBackInStockEmail(p: { tenantName: string; productName: string; productUrl: string; cancelUrl: string; image?: string }) {
  const img = p.image && /^https:\/\//.test(p.image) ? `<p><img src="${escapeHtml(p.image)}" alt="" width="120" style="border-radius:8px"/></p>` : "";
  return {
    subject: `${singleLine(p.productName)} is back in stock`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px"><h2>Good news from ${escapeHtml(p.tenantName)}</h2>${img}<p><strong>${escapeHtml(p.productName)}</strong> is back in stock.</p><p><a href="${escapeHtml(p.productUrl)}">View product</a></p><p style="font-size:12px;color:#666">You asked to be told when this returned. We send this once. <a href="${escapeHtml(p.cancelUrl)}">Stop notifications for this product</a>.</p></div>`,
  };
}

/** Provider errors can echo the recipient address: never log it. */
function redact(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(/[^\s@<>"']+@[^\s@<>"']+/g, "[email]").slice(0, 300);
}

export type NotifyOutcome = { claimed: number; sent: number; failed: number; capped: boolean; skipped?: string };

/** Notifies up to one capped pass of watchers of a restocked product. Safe to call repeatedly. */
async function notifyStockWatchersInner(tenantId: string, productId: string, overrides: Partial<NotifyDeps> = {}): Promise<NotifyOutcome> {
  const deps = { ...defaultDeps, ...overrides };
  const batchSize = deps.batchSize ?? NOTIFY_BATCH_SIZE;
  const cap = deps.dailyCap ?? TENANT_DAILY_SEND_CAP;
  const out: NotifyOutcome = { claimed: 0, sent: 0, failed: 0, capped: false };
  if (!(await requirePlan(tenantId, "standard"))) return { ...out, skipped: "plan" };

  const ctx = await withTenantContext(tenantId, async (tx) => {
    const [product, tenant] = await Promise.all([
      tx.product.findFirst({ where: { id: productId, tenantId, isActive: true, archivedAt: null, stock: { gt: 0 } }, select: { name: true, images: true } }),
      tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true, subdomain: true, status: true, deletedAt: true } }),
    ]);
    return { product, tenant };
  });
  if (!ctx.product || !ctx.tenant || ctx.tenant.status !== "active" || ctx.tenant.deletedAt) return { ...out, skipped: "not_eligible" };

  for (;;) {
    const claimed = await withTenantContext(tenantId, async (tx) => {
      const sent24h = await tx.stockWatch.count({ where: { tenantId, notifiedAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } });
      const room = Math.min(batchSize, cap - sent24h);
      if (room <= 0) return { capped: true, rows: [] as { id: string; customerId: string; email: string }[] };
      const rows = await tx.$queryRaw<{ id: string; customerId: string }[]>`
        UPDATE "StockWatch" SET "notifiedAt" = now()
        WHERE id IN (
          SELECT sw.id FROM "StockWatch" sw JOIN "User" u ON u.id = sw."customerId"
          WHERE sw."tenantId" = ${tenantId} AND sw."productId" = ${productId} AND sw."notifiedAt" IS NULL AND u."isBlocked" = false
          ORDER BY sw."createdAt", sw.id LIMIT ${room} FOR UPDATE OF sw SKIP LOCKED)
        RETURNING id, "customerId"`;
      const users = rows.length
        ? await tx.user.findMany({ where: { id: { in: rows.map((r) => r.customerId) }, tenantId }, select: { id: true, email: true } })
        : [];
      const em = new Map(users.map((u) => [u.id, u.email]));
      return { capped: false, rows: rows.map((r) => ({ ...r, email: em.get(r.customerId) ?? "" })) };
    });
    if (claimed.capped) out.capped = true;
    if (claimed.rows.length === 0) break;
    out.claimed += claimed.rows.length;
    for (const row of claimed.rows) {
      try {
        if (!row.email) throw new Error("no email");
        const origin = tenantOrigin(ctx.tenant.subdomain);
        const mail = buildBackInStockEmail({
          tenantName: ctx.tenant.name,
          productName: ctx.product.name,
          productUrl: `${origin}/products/${productId}`,
          cancelUrl: `${origin}/api/storefront/stock-watch/cancel?token=${encodeURIComponent(signStockWatchToken(tenantId, row.id))}`,
          image: ctx.product.images[0],
        });
        await deps.sendEmail({ to: row.email, ...mail });
        out.sent += 1;
      } catch (err) {
        out.failed += 1;
        console.error("[stock-watch] send failed; releasing claim", redact(err));
        try {
          await withTenantContext(tenantId, (tx) => tx.$executeRaw`UPDATE "StockWatch" SET "notifiedAt" = NULL WHERE id = ${row.id} AND "tenantId" = ${tenantId}`);
        } catch (releaseErr) {
          // Must not abort the rest of the claimed batch (those rows would be marked notified but never emailed).
          console.error("[stock-watch] claim release failed", redact(releaseErr));
        }
      }
    }
    if (out.failed > 0) break; // do not hot-loop on a failing provider; Inngest retries the step
  }
  return out;
}

/** Safety-net sweep: products with un-notified watchers that currently have stock (per tenant: RLS-scoped). */
export async function listProductsWithPendingWatchers(): Promise<{ tenantId: string; productId: string }[]> {
  const tenants = await prisma.tenant.findMany({ where: { status: "active", deletedAt: null, plan: { not: "startup" } }, select: { id: true } });
  const out: { tenantId: string; productId: string }[] = [];
  for (const t of tenants) {
    let rows: { productId: string }[];
    try {
      rows = await withTenantContext(t.id, (tx) =>
        tx.$queryRaw<{ productId: string }[]>`
        SELECT DISTINCT sw."productId" FROM "StockWatch" sw JOIN "Product" p ON p.id = sw."productId"
        WHERE sw."tenantId" = ${t.id} AND sw."notifiedAt" IS NULL AND p.stock > 0 AND p."isActive" = true AND p."archivedAt" IS NULL LIMIT 50`
      );
    } catch (err) {
      // One tenant's failure must not starve every other tenant's sweep.
      console.error("[stock-watch] sweep list failed for a tenant", err instanceof Error ? err.message : err);
      continue;
    }
    for (const r of rows) out.push({ tenantId: t.id, productId: r.productId });
    if (out.length >= 200) break;
  }
  return out;
}

export const notifyStockWatchers = withTenantEmailContext(notifyStockWatchersInner);

// F-1086: a watch nobody has acted on for 90 days is dropped, so old watches stop filling the per-customer cap.
export const STOCK_WATCH_MAX_AGE_DAYS = 90;

/** Deletes un-notified watches older than the cutoff for ONE tenant (RLS-scoped). Returns rows removed. */
export async function expireStaleStockWatches(tenantId: string, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - STOCK_WATCH_MAX_AGE_DAYS * 24 * 3600 * 1000);
  const res = await withTenantContext(tenantId, (tx) => tx.stockWatch.deleteMany({ where: { tenantId, notifiedAt: null, createdAt: { lt: cutoff } } }));
  return res.count;
}

export async function expireStaleStockWatchesAllTenants(): Promise<number> {
  const tenants = await prisma.tenant.findMany({ where: { status: "active", deletedAt: null, plan: { not: "startup" } }, select: { id: true } });
  let removed = 0;
  for (const t of tenants) {
    try {
      removed += await expireStaleStockWatches(t.id);
    } catch (err) {
      console.error("[stock-watch] expiry failed for a tenant", err instanceof Error ? err.message : err);
    }
  }
  return removed;
}
