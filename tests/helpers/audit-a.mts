/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: fake Stripe / session stubs / loosely typed route modules */
// Shared fixtures for the audit-a (money / checkout / orders / billing) regression + probe suites.
// Real Neon (dev DB), THROWAWAY tenants only (tag "auda"), purged by purgeTenant(). Stripe is TEST-only and is never called for real:
// installFakeStripe() replaces the methods on the cached platform client, so no network request leaves the machine.
import { createTenant, purgeTenant } from "./r12i.mts";

export { purgeTenant, createTenant };
export const TAG = "auda";

export type Fx = {
  T: string;
  sub: string;
  owner: string;
  admin: string;
  fin: string;
  om: string;
  pm: string;
  cm: string;
  c1: string;
  c2: string;
  cat: string;
  products: { id: string; price: number; stock: number }[];
};

export async function seedTenant(plan: "startup" | "standard" | "business", prices: number[] = [10, 19.99, 0.1], stocks: number[] = [50, 50, 50], opts: { connect?: boolean } = {}): Promise<Fx> {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const sub = `${TAG}-${run}`;
  const T = await createTenant(sub, plan, `${TAG} ${run}`);
  if (opts.connect !== false) await prisma.tenant.update({ where: { id: T }, data: { stripeConnectAccountId: "acct_audita_fake", stripeOnboardingComplete: true } });
  const ids = (n: string) => `${TAG}_${n}_${run}`;
  const fx: Fx = { T, sub, owner: ids("owner"), admin: ids("admin"), fin: ids("fin"), om: ids("om"), pm: ids("pm"), cm: ids("cm"), c1: ids("c1"), c2: ids("c2"), cat: "", products: [] };
  await withTenantContext(T, async (tx) => {
    const staff: [string, string][] = [[fx.owner, "tenant_owner"], [fx.admin, "tenant_admin"], [fx.fin, "finance_manager"], [fx.om, "order_manager"], [fx.pm, "product_manager"], [fx.cm, "content_manager"]];
    for (const [id, role] of staff) await tx.user.create({ data: { id, tenantId: T, roles: [role as never], name: `${TAG} ${role}`, email: `${id}@audita.invalid`, passwordHash: "x" } });
    for (const id of [fx.c1, fx.c2]) await tx.user.create({ data: { id, tenantId: T, roles: ["customer"], name: `${TAG} cust`, email: `${id}@audita.invalid`, passwordHash: "x" } });
    const cat = await tx.category.create({ data: { tenantId: T, name: `${TAG} cat` } });
    fx.cat = cat.id;
    for (let i = 0; i < prices.length; i++) {
      const p = await tx.product.create({ data: { tenantId: T, categoryId: cat.id, name: `${TAG} p${i}`, description: "d", price: prices[i], stock: stocks[i] ?? 50, images: [] } });
      fx.products.push({ id: p.id, price: prices[i], stock: stocks[i] ?? 50 });
    }
  }, { timeout: 120_000, maxWait: 30_000 });
  return fx;
}

export const ADDR = { fullName: "Audit A", phone: "+10000000000", line1: "1 Test Rd", line2: "", city: "Testville", region: "", postalCode: "", country: "US" };

/** Puts `lines` ([productIndex, qty]) in customer's cart, with a saved address. Returns the cart id. */
export async function fillCart(fx: Fx, customerId: string, lines: [number, number][]): Promise<string> {
  const { withTenantContext } = await import("../../lib/auth-db");
  return withTenantContext(fx.T, async (tx) => {
    await tx.cart.deleteMany({ where: { tenantId: fx.T, customerId } });
    const cart = await tx.cart.create({ data: { tenantId: fx.T, customerId, shippingAddress: ADDR, items: { create: lines.map(([i, q]) => ({ productId: fx.products[i].id, quantity: q })) } }, select: { id: true } });
    return cart.id;
  });
}

export type StripeCalls = { name: string; args: unknown[] }[];

/** Replaces the platform Stripe client methods with in-memory fakes. Returns the call log + a mutable state. */
export async function installFakeStripe(over: Record<string, (...a: any[]) => any> = {}) {
  const { getStripe } = await import("../../lib/stripe/client");
  const s = getStripe() as any;
  const calls: StripeCalls = [];
  const state = { sessions: new Map<string, any>(), seq: 0 };
  const uniq = Math.random().toString(36).slice(2, 8); // Order.stripeCheckoutSessionId is UNIQUE in the DB: ids must not repeat across installFakeStripe() calls
  const rec = (name: string, fn: (...a: any[]) => any) => (...args: any[]) => {
    calls.push({ name, args });
    return Promise.resolve(over[name] ? over[name](...args) : fn(...args));
  };
  s.checkout.sessions.create = rec("sessions.create", (params: any, opts: any) => {
    const key = opts?.idempotencyKey;
    for (const v of state.sessions.values()) if (v._key === key) return v;
    const id = `cs_audita_${uniq}_${++state.seq}`;
    const sess = { id, url: `https://stripe.test/pay/${id}`, status: "open", expires_at: Math.floor(Date.now() / 1000) + 86400, metadata: params.metadata, client_reference_id: params.client_reference_id, _key: key, _params: params };
    state.sessions.set(id, sess);
    return sess;
  });
  s.checkout.sessions.retrieve = rec("sessions.retrieve", (id: string) => state.sessions.get(id) ?? Promise.reject(Object.assign(new Error("no such session"), { type: "StripeInvalidRequestError" })));
  s.checkout.sessions.expire = rec("sessions.expire", (id: string) => {
    const x = state.sessions.get(id);
    if (!x) throw Object.assign(new Error("no such session"), { type: "StripeInvalidRequestError" });
    if (x.status === "complete") throw Object.assign(new Error("already complete"), { type: "StripeInvalidRequestError" });
    x.status = "expired";
    x.url = null;
    return x;
  });
  s.coupons.create = rec("coupons.create", (p: any) => ({ id: `co_audita_${uniq}_${++state.seq}`, ...p }));
  s.customers.create = rec("customers.create", (p: any) => ({ id: `cus_audita_${uniq}_${++state.seq}`, ...p }));
  return { stripe: s, calls, state };
}

/** purgeTenant + the child tables r12i's generic purge cannot reach (no tenantId column). Throwaway tenants only. */
export async function purgeAll(tenantId: string): Promise<void> {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { prisma } = await import("../../lib/prisma");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(tenantId)) throw new Error("purgeAll: unexpected tenant id");
  // ONE round trip: a DO block deletes children first and skips any table that does not apply. Each statement over the remote DB is ~0.3-3 s, so the
  // generic per-table multi-pass purge of r12i (75 tables x several passes) alone takes minutes: it is only the fallback.
  const tables: [string, string][] = [
    ["DiscountRedemption", '"discountId" IN (SELECT id FROM "Discount" WHERE "tenantId" = T)'],
    ["OrderNote", '"orderId" IN (SELECT id FROM "Order" WHERE "tenantId" = T)'],
    ["OrderItem", '"orderId" IN (SELECT id FROM "Order" WHERE "tenantId" = T)'],
    ["ReturnRequest", '"tenantId" = T'],
    ["ProductReview", '"tenantId" = T'],
    ["CartItem", '"cartId" IN (SELECT id FROM "Cart" WHERE "tenantId" = T)'],
    ["BundleCartItem", '"cartId" IN (SELECT id FROM "Cart" WHERE "tenantId" = T)'],
    ["Cart", '"tenantId" = T'],
    ["Order", '"tenantId" = T'],
    ["BundleItem", '"tenantId" = T'],
    ["Bundle", '"tenantId" = T'],
    ["Discount", '"tenantId" = T'],
    ["LowStockEvent", '"tenantId" = T'],
    ["StockWatch", '"tenantId" = T'],
    ["Wishlist", '"tenantId" = T'],
    ["ProductDosageConfig", '"tenantId" = T'],
    ["Product", '"tenantId" = T'],
    ["Category", '"tenantId" = T'],
    // Module 17: SectionContent.tenantId is ON DELETE SET NULL; rows left behind are NULLed by tenant.delete and collide on the COALESCE("tenantId", '') partial unique indexes
    // (live / draft per section) with every OTHER purged tenant's leftovers: that was the "tenant.delete unique-constraint" failure. Delete them (and the page tables) first.
    ["PageRedirect", '"tenantId" = T'],
    ["CustomPage", '"tenantId" = T'],
    ["PageRevision", '"tenantId" = T'],
    ["PageLayoutDraft", '"tenantId" = T'],
    ["EditorIdempotency", '"tenantId" = T'],
    ["SectionContent", '"tenantId" = T'],
    ["NotificationOutbox", '"tenantId" = T'],
    ["TenantInvoiceCounter", '"tenantId" = T'],
    ["AuditLog", '"tenantId" = T'],
    ["Session", '"userId" IN (SELECT id FROM "User" WHERE "tenantId" = T)'],
    ["User", '"tenantId" = T'],
    ["PlatformInvoice", '"tenantId" = T'],
  ];
  const q = "'" + tenantId + "'";
  const body = tables.map(([t, w]) => "BEGIN DELETE FROM \"" + t + "\" WHERE " + w.replace(/\bT\b/g, q) + "; EXCEPTION WHEN OTHERS THEN NULL; END;").join("\n");
  await withTenantContext(
    tenantId,
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.$executeRawUnsafe("DO $purge$ BEGIN\n" + body + "\nEND $purge$");
    },
    { timeout: 120_000, maxWait: 30_000 }
  ).catch((e) => console.error("[purgeAll] fast pass failed:", String(e).slice(0, 200)));
  try {
    await prisma.tenant.delete({ where: { id: tenantId } });
  } catch {
    await purgeTenant(tenantId); // something unusual is left: the generic purge copes with every table
  }
}

/** Replaces Resend sends with an in-memory capture: NOTHING leaves the machine. */
export async function captureEmails() {
  const { resend } = await import("../../lib/resend");
  const sent: { to: unknown; subject: string; html: string }[] = [];
  (resend.emails as unknown as { send: unknown }).send = async (p: { to: unknown; subject: string; html: string }) => {
    sent.push({ to: p.to, subject: p.subject, html: p.html });
    return { data: { id: `cap_${sent.length}` }, error: null };
  };
  return sent;
}

let ordSeq = 0;
/** Inserts a pending Order (+ items) like createStripeCheckoutSession would. lines = [productIndex, qty][]. total/subtotal in major units. */
export async function mkOrder(
  fx: Fx,
  customerId: string,
  lines: [number, number][],
  o: { status?: string; total?: number; discountId?: string | null; discountAmount?: number; session?: string; pi?: string; fee?: number; tax?: number; refunded?: number; createdAt?: Date; extra?: Record<string, unknown> } = {}
): Promise<{ id: string; total: number; session: string }> {
  const { withTenantContext } = await import("../../lib/auth-db");
  const sub = lines.reduce((s, [i, q]) => s + Math.round(fx.products[i].price * 100) * q, 0) / 100;
  const total = o.total ?? sub - (o.discountAmount ?? 0);
  const n = ++ordSeq;
  const session = o.session ?? `cs_${TAG}_${fx.sub}_${n}`;
  const row = await withTenantContext(fx.T, (tx) =>
    tx.order.create({
      data: {
        tenantId: fx.T, customerId, status: (o.status ?? "pending") as never, subtotal: sub, tax: o.tax ?? 0, total, currency: "USD",
        applicationFeeAmount: o.fee ?? 0, shippingAddress: ADDR, checkoutIdempotencyKey: `k${n}-${fx.sub}`, stripeCheckoutSessionId: session,
        discountAmount: o.discountAmount ?? 0, discountId: o.discountId ?? null, refundedAmount: o.refunded ?? 0,
        ...(o.pi ? { stripePaymentIntentId: o.pi } : {}), ...(o.createdAt ? { createdAt: o.createdAt } : {}), ...(o.extra ?? {}),
        items: { create: lines.map(([i, q]) => ({ productId: fx.products[i].id, name: `${TAG} p${i}`, price: fx.products[i].price, quantity: q })) },
      },
      select: { id: true },
    }),
    { timeout: 120_000, maxWait: 30_000 }
  );
  return { id: row.id, total, session };
}

export const stockOf = async (fx: Fx, idx: number) => (await (await import("../../lib/auth-db")).withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[idx].id }, select: { stock: true } }))).stock;
export const orderRow = async (fx: Fx, id: string) => (await (await import("../../lib/auth-db")).withTenantContext(fx.T, (tx) => tx.order.findUniqueOrThrow({ where: { id } })));

export function sessionEvent(orderId: string, session: string, pi: string, totalMinor: number, taxMinor = 0, extra: Record<string, unknown> = {}) {
  return { id: `evt_${Math.random().toString(36).slice(2)}`, type: "checkout.session.completed", data: { object: { id: session, client_reference_id: orderId, payment_status: "paid", payment_intent: pi, currency: "usd", amount_total: totalMinor + taxMinor, total_details: { amount_tax: taxMinor }, ...extra } } } as never;
}

/** Inngest-style retry (the webhook job has retries: 4): the remote dev DB makes concurrent transactions hit Prisma's 15s limit, production retries them. */
export async function retrying<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw last;
}
