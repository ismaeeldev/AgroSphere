/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: fake Stripe / session stubs / loosely typed route modules */
// LIVE check of the storefront money path against the running server (default http://127.0.0.1:3300; override with LIVE_PORT). NOT a *.test.mts: run it by hand
// AFTER a rebuild: npx tsx --env-file=.env.local tests/audit/audit-a-live-storefront.mts
// Uses ONE throwaway tenant (tag auda) with a fake Connect id, real customer sessions and the REAL Stripe TEST API (the fake connected account makes Stripe
// refuse the session, so no money can move). Every expectation is printed as "ok" or "FAIL expected ... got ...". Exit code 1 on any FAIL. Purges its tenant.
import http from "node:http";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { createTenantSession } = await import("../../lib/auth/tenant-credentials");
const { tenantSessionCookie } = await import("../../lib/auth/tenant-auth");
const { withTenantContext } = await import("../../lib/auth-db");

const PORT = Number(process.env.LIVE_PORT ?? 3300);
let failed = 0;
function expectEq(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `: expected ${JSON.stringify(want)} got ${JSON.stringify(got)}`}`);
}
function req(method: string, path: string, o: { host: string; cookie?: string; origin?: string | null; body?: unknown; raw?: string; headers?: Record<string, string> }) {
  return new Promise<{ status: number; json: any; text: string; headers: http.IncomingHttpHeaders }>((resolve, reject) => {
    const payload = o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined);
    const headers: Record<string, string> = { Host: o.host, ...(o.origin === null ? {} : { Origin: o.origin ?? `http://${o.host}` }), ...(o.cookie ? { Cookie: o.cookie } : {}), ...(payload !== undefined ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) } : {}), ...(o.headers ?? {}) };
    const r = http.request({ host: "127.0.0.1", port: PORT, method, path, headers }, (res) => {
      let t = "";
      res.on("data", (c) => (t += c));
      res.on("end", () => {
        let j: any = null;
        try { j = JSON.parse(t); } catch { /* not json */ }
        resolve({ status: res.statusCode ?? 0, json: j, text: t, headers: res.headers });
      });
    });
    r.on("error", reject);
    r.setTimeout(60_000, () => r.destroy(new Error("timeout")));
    if (payload !== undefined) r.write(payload);
    r.end();
  });
}

const A = await H.seedTenant("business", [10, 19.99, 4], [10, 50, 50]);
const B = await H.seedTenant("business", [10], [50]);
const host = `${A.sub}.localhost:${PORT}`;
try {
  const ver = async (id: string) => (await withTenantContext(A.T, (tx) => tx.user.findUniqueOrThrow({ where: { id }, select: { sessionVersion: true } }))).sessionVersion;
  const s1 = await createTenantSession(A.c1, await ver(A.c1));
  const cookie = `${tenantSessionCookie.name}=${s1.sessionToken}`;
  const addr = { fullName: "Audit A", phone: "+10000000000", line1: "1 Test Rd", line2: "", city: "Testville", region: "", postalCode: "", country: "US" };
  const key = () => crypto.randomUUID();
  const post = (body: unknown, k: string | null = key(), origin?: string | null) => req("POST", "/api/storefront/checkout/create-session", { host, cookie, origin, body, headers: k ? { "Idempotency-Key": k } : {} });

  // --- framing and validation order ---
  expectEq("unauthenticated -> 401", (await req("POST", "/api/storefront/checkout/create-session", { host, body: {}, headers: { "Idempotency-Key": key() } })).status, 401);
  expectEq("missing key -> 400 idempotency_key_required", (await post({ shippingAddress: addr }, null)).json?.error, "idempotency_key_required");
  expectEq("cross-origin -> 403", (await post({ shippingAddress: addr }, key(), "https://evil.example")).status, 403);
  expectEq("empty cart -> cart_empty", (await post({ shippingAddress: addr })).json?.error, "cart_empty");

  await H.fillCart(A, A.c1, [[0, 12]]); // stock 10
  const over = await post({ shippingAddress: addr });
  expectEq("12 > stock 10 -> 409 insufficient_stock", [over.status, over.json?.error, over.json?.items?.[0]?.available], [409, "insufficient_stock", 10]);

  // --- A-005: loose line + bundle share a product (each passes alone) ---
  const bundle = await withTenantContext(A.T, async (tx) => {
    const b = await tx.bundle.create({ data: { tenantId: A.T, name: "auda live bundle", bundlePrice: 12, items: [] } });
    await tx.bundleItem.create({ data: { tenantId: A.T, bundleId: b.id, productId: A.products[0].id, quantity: 2 } });
    await tx.bundleItem.create({ data: { tenantId: A.T, bundleId: b.id, productId: A.products[2].id, quantity: 1 } });
    return b;
  });
  const cartId = await H.fillCart(A, A.c1, [[0, 8]]);
  await withTenantContext(A.T, (tx) => tx.bundleCartItem.create({ data: { tenantId: A.T, cartId, bundleId: bundle.id, quantity: 2 } })); // needs 4 of product 0
  const combo = await post({ shippingAddress: addr });
  expectEq("A-005 8 loose + 2 bundles x2 of the same product (12 > 10) -> 409 insufficient_stock BEFORE any payment", [combo.status, combo.json?.error], [409, "insufficient_stock"]);
  expectEq("A-005 the loose line is trimmed to what the bundles leave (6)", combo.json?.items?.[0]?.available, 6);
  await withTenantContext(A.T, (tx) => tx.bundleCartItem.deleteMany({ where: { cartId } }));

  // --- A-010: NUL in the address is a field error, not a 500 ---
  await H.fillCart(A, A.c1, [[1, 2]]);
  const nul = await post({ shippingAddress: { ...addr, fullName: "A\u0000B" } });
  expectEq("A-010 NUL in fullName -> 400 validation_error with a field error", [nul.status, nul.json?.error, !!nul.json?.fieldErrors?.fullName], [400, "validation_error", true]);
  const nulCode = await post({ shippingAddress: addr, discountCode: "A\u0000B" });
  expectEq("A-013 NUL in the discount code -> 400, not 500", [nulCode.status, nulCode.json?.error], [400, "validation_error"]);
  const nulLicense = await post({ shippingAddress: addr, applicatorLicenseRef: "L\u0000X" });
  expectEq("A-013 NUL in the license reference (not required for this cart) is ignored or refused, never a 500", nulLicense.status < 500, true);
  const uni = await post({ shippingAddress: { ...addr, fullName: "José Åström 王小明 🌾" } });
  expectEq("unicode name is accepted and reaches Stripe (422 from the fake Connect account, nothing charged)", [uni.status, uni.json?.error], [422, "payment_unavailable"]);
  expectEq("no order left behind after the Stripe refusal", await withTenantContext(A.T, (tx) => tx.order.count({ where: { tenantId: A.T, customerId: A.c1 } })), 0);

  // --- A-004: below Stripe's minimum after a big coupon -> a precise 400 ---
  await prisma.tenant.update({ where: { id: A.T }, data: { minimumOrderAmount: null } });
  const d = await withTenantContext(A.T, (tx) => tx.discount.create({ data: { tenantId: A.T, code: "AUDA99", type: "percentage", value: 99, usageLimitPerCustomer: null } }));
  void d;
  await H.fillCart(A, A.c1, [[2, 1]]); // 4.00 -> 0.04 after 99%
  const tiny = await post({ shippingAddress: addr, discountCode: "AUDA99" });
  // Informational: with a FAKE connected account Stripe may report the bad destination before it checks the amount, so only the mapping is asserted in
  // tests/audit/audit-a-checkout-db.test.mts (A-004). Either answer below is acceptable here; a 500 is not.
  console.log(`info A-004 0.04 net -> ${tiny.status} ${tiny.json?.error} (400 charge_too_small once Stripe checks the amount first, 422 payment_unavailable if it rejects the fake account first)`);
  expectEq("A-004 a tiny net is a clean 4xx, never a 5xx", tiny.status >= 400 && tiny.status < 500, true);

  // --- IDOR on customer routes ---
  const mine = await H.mkOrder(A, A.c1, [[1, 1]]);
  const theirs = await H.mkOrder(A, A.c2, [[1, 1]]);
  const foreign = await H.mkOrder(B, B.c1, [[0, 1]]);
  const st = (id: string) => req("GET", `/api/storefront/orders/${id}/status`, { host, cookie });
  expectEq("order status own / other customer / other tenant", [(await st(mine.id)).status, (await st(theirs.id)).status, (await st(foreign.id)).status], [200, 404, 404]);
  for (const [name, path] of [["cancel", "cancel"], ["return", "return"], ["invoice", "invoice"], ["reorder", "reorder"]] as const) {
    const r = await req("POST", `/api/storefront/profile/orders/${theirs.id}/${path}`, { host, cookie, body: path === "return" ? { reason: "damaged" } : {} });
    expectEq(`${name} another customer's order -> 404`, r.status, 404);
  }
  expectEq("their order untouched", (await withTenantContext(A.T, (tx) => tx.order.findUniqueOrThrow({ where: { id: theirs.id }, select: { status: true } }))).status, "pending");

  // --- webhook endpoint framing ---
  const root = `localhost:${PORT}`;
  expectEq("webhook: no signature / bad signature / GET / 1.1 MB", [
    (await req("POST", "/api/webhooks/stripe", { host: root, origin: null, body: { id: "evt_x" } })).status,
    (await req("POST", "/api/webhooks/stripe", { host: root, origin: null, headers: { "Stripe-Signature": "t=1,v1=bad" }, body: { id: "evt_x" } })).status,
    (await req("GET", "/api/webhooks/stripe", { host: root, origin: null })).status,
    (await req("POST", "/api/webhooks/stripe", { host: root, origin: null, headers: { "Stripe-Signature": "t=1,v1=x" }, raw: "x".repeat(1_100_000) })).status,
  ], [400, 400, 405, 413]);
} catch (e) {
  failed++;
  console.log("ERROR", String((e as Error)?.stack ?? e).slice(0, 700));
} finally {
  await prisma.session.deleteMany({ where: { userId: { in: [A.c1, A.c2] } } }).catch(() => 0);
  await H.purgeAll(A.T);
  await H.purgeAll(B.T);
  await prisma.$disconnect();
  console.log(failed === 0 ? "ALL OK" : `${failed} FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
}
