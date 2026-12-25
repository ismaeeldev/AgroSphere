/* eslint-disable @typescript-eslint/no-explicit-any -- dev QA script */
// D3 live IDOR matrix, 3 real customers on throwaway tenants d3a/d3b (create with scripts/_scratch/_d3/tenants.mts). Port configurable.
//   D3_PORT=3300 D3_STATE=<json path outside repo> npx tsx --env-file=.env.local scripts/_scratch/_d3/idor.mts
import { writeFileSync } from "node:fs";
const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const { rotateSignupVerificationToken } = await import("../../../lib/email-verification");
const { generateHashedToken } = await import("../../../lib/password-reset");
const { signStockWatchToken } = await import("../../../lib/stock-watch/token");
const { signUnsubscribeToken } = await import("../../../lib/newsletter/service");
const PORT = process.env.D3_PORT ?? "3300";
const A = "d3a", B = "d3b";
const BASE = (s: string) => `http://${s}.localhost:${PORT}`;
const tid: Record<string, string> = {};
for (const s of [A, B]) tid[s] = (await prisma.tenant.findUniqueOrThrow({ where: { subdomain: s }, select: { id: true } })).id;
let bad = 0;
const rec = (name: string, ok: boolean, ev = "") => { if (!ok) bad++; console.log(ok ? "PASS" : "FAIL", name, "|", ev); };
let n = Math.floor(Math.random() * 20000);
async function call(sub: string, path: string, o: { method?: string; body?: unknown; cookie?: string } = {}) {
  n++;
  const r = await fetch(BASE(sub) + path, { method: o.method ?? "GET", redirect: "manual", headers: { "content-type": "application/json", origin: BASE(sub), "x-forwarded-for": `10.${33 + (n % 200)}.${Math.floor(n / 250) % 250}.${n % 250}`, ...(o.cookie ? { cookie: o.cookie } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* html */ }
  const sc = r.headers.getSetCookie?.() ?? []; const m = sc.map((c) => c.match(/agrosphere\.tenant-session-token=([^;]*)/)).find(Boolean);
  return { status: r.status, text, json, cookie: m ? `agrosphere.tenant-session-token=${m[1]}` : null };
}
const rnd = Date.now().toString(36);
async function mkCustomer(sub: string, name: string) {
  const email = `d3.${name.toLowerCase()}.${rnd}@example.test`, pw = "D3-pass-" + rnd + "Z9";
  let s = await call(sub, "/api/customer/signup", { method: "POST", body: { name, email, password: pw } });
  for (let i = 0; i < 3 && s.status >= 500; i++) { await new Promise((r) => setTimeout(r, 3000)); s = await call(sub, "/api/customer/signup", { method: "POST", body: { name, email, password: pw } }); }
  let u: { id: string } | null = null;
  for (let i = 0; i < 40 && !u; i++) { u = await withTenantContext(tid[sub], (tx) => tx.user.findFirst({ where: { email, tenantId: tid[sub], passwordHash: { not: null } }, select: { id: true } })); if (!u) await new Promise((r) => setTimeout(r, 1500)); }
  if (!u) throw new Error(`signup produced no user ${sub} ${s.status} ${s.text}`);
  const tok = await rotateSignupVerificationToken(tid[sub], u.id);
  const vv = await call(sub, "/api/customer/verify-email/confirm", { method: "POST", cookie: s.cookie ?? undefined, body: { token: tok } });
  
  let l = await call(sub, "/api/customer/login", { method: "POST", body: { email, password: pw } });
  for (let i = 0; i < 8 && !l.cookie; i++) { await new Promise((r) => setTimeout(r, 4000)); l = await call(sub, "/api/customer/login", { method: "POST", body: { email, password: pw } }); }
  if (!l.cookie) throw new Error(`login failed ${sub} ${name}: ${s.status} ${l.status} ${l.text}`);
  return { sub, id: u.id, email, pw, cookie: l.cookie, name };
}
const X = await mkCustomer(A, "Xavier"), X2 = await mkCustomer(A, "Xena"), Y = await mkCustomer(B, "Yara");
const prod: Record<string, string> = {};
for (const s of [A, B]) prod[s] = (await withTenantContext(tid[s], (tx) => tx.product.findFirstOrThrow({ where: { tenantId: tid[s], isActive: true }, select: { id: true } }))).id;
async function mkOrder(sub: string, cust: { id: string }, status: any) {
  return withTenantContext(tid[sub], (tx) => tx.order.create({ data: { tenantId: tid[sub], customerId: cust.id, status, subtotal: 10, tax: 0, total: 10, applicationFeeAmount: 0, shippingAddress: { fullName: "T", line1: "1", city: "C", country: "KE" }, items: { create: [{ productId: prod[sub], name: "P", price: 10, quantity: 1 }] } } as any, select: { id: true } }));
}
const OX = await mkOrder(A, X, "delivered"), OX2 = await mkOrder(A, X2, "delivered"), OY = await mkOrder(B, Y, "delivered");
if (process.env.D3_STATE) writeFileSync(process.env.D3_STATE, JSON.stringify({ X, X2, Y, OX: OX.id, OX2: OX2.id, OY: OY.id, prodA: prod[A], prodB: prod[B] }));
const addrBody = (l: string) => ({ label: l, fullName: l, phone: "+254700000001", line1: l + " St", line2: "", city: "Nairobi", region: "Nairobi", postalCode: "00100", country: "KE", isDefault: true });
const aX = (await call(A, "/api/storefront/profile/addresses", { method: "POST", cookie: X.cookie, body: addrBody("XAddr") })).json;
const aX2 = (await call(A, "/api/storefront/profile/addresses", { method: "POST", cookie: X2.cookie, body: addrBody("X2Addr") })).json;
const aY = (await call(B, "/api/storefront/profile/addresses", { method: "POST", cookie: Y.cookie, body: addrBody("YAddr") })).json;
const idOf = (j: any) => j?.address?.id ?? j?.id;
const addrX = idOf(aX), addrY = idOf(aY);
rec("fixture addresses created", !!addrX && !!idOf(aX2) && !!addrY, JSON.stringify([aX, aY]).slice(0, 150));
// 1 order status
rec("1 own order status 200", (await call(A, `/api/storefront/orders/${OX.id}/status`, { cookie: X.cookie })).status === 200);
for (const [lab, host, ck, oid] of [["X->X2 order (same tenant)", A, X.cookie, OX2.id], ["X->Y order (other tenant, host A)", A, X.cookie, OY.id], ["Y->X order (host B)", B, Y.cookie, OX.id]] as const) {
  const r = await call(host, `/api/storefront/orders/${oid}/status`, { cookie: ck });
  rec(`1 status ${lab} 404`, r.status === 404, `${r.status}`);
}
// 2 order actions
for (const act of ["invoice", "reorder", "cancel", "return"]) {
  for (const [lab, host, ck, oid] of [["same-tenant other customer", A, X.cookie, OX2.id], ["cross-tenant id on own host", A, X.cookie, OY.id]] as const) {
    const r = await call(host, `/api/storefront/profile/orders/${oid}/${act}`, { method: "POST", cookie: ck, body: act === "return" ? { reason: "damaged", note: "x" } : {} });
    rec(`2 ${act} ${lab} -> 404`, r.status === 404, `${r.status} ${r.text.slice(0, 80)}`);
  }
}
const own = await call(A, `/api/storefront/profile/orders/${OX.id}/invoice`, { method: "POST", cookie: X.cookie, body: {} });
rec("2 control: own invoice not 404/5xx", own.status < 500 && own.status !== 404, `${own.status}`);
for (const [lab, host, ck, oid] of [["X views X2 order page", A, X.cookie, OX2.id], ["X views Y order page", A, X.cookie, OY.id]] as const) {
  const r = await call(host, `/profile/orders/${oid}`, { cookie: ck });
  rec(`2b page ${lab} not rendered`, r.status === 404 || (r.status >= 300 && r.status < 400) || (r.status === 200 && !r.text.includes(oid)), `${r.status}`);
}
const ownPage = await call(A, `/profile/orders/${OX.id}`, { cookie: X.cookie });
rec("2b control own order page 200", ownPage.status === 200, `${ownPage.status}`);
// 3 addresses
for (const [lab, host, ck, aid, m] of [["X2 PUT X addr", A, X2.cookie, addrX, "PUT"], ["X2 DELETE X addr", A, X2.cookie, addrX, "DELETE"], ["Y PUT X addr on host B", B, Y.cookie, addrX, "PUT"], ["X DELETE Y addr on host A", A, X.cookie, addrY, "DELETE"]] as const) {
  const r = await call(host, `/api/storefront/profile/addresses/${aid}`, { method: m, cookie: ck, body: m === "PUT" ? addrBody("HACK") : undefined });
  rec(`3 ${lab} -> 404`, r.status === 404, `${r.status}`);
}
const still = await withTenantContext(tid[A], (tx) => tx.customerAddress.findFirst({ where: { id: addrX } }));
rec("3 X address unchanged after attacks", !!still && still.label === "XAddr", `label=${still?.label}`);
X.cookie = (await call(A, "/api/customer/login", { method: "POST", body: { email: X.email, password: X.pw } })).cookie!; // (cross-host attack above may have burned the session by design)
const listX = await call(A, "/api/storefront/profile/addresses", { cookie: X.cookie });
rec("3 X address list contains only own", JSON.stringify(listX.json).includes("XAddr") && !JSON.stringify(listX.json).includes("X2Addr"), `${listX.status}`);
const ma = await call(A, "/api/storefront/profile/addresses", { method: "POST", cookie: X.cookie, body: { ...addrBody("MA"), customerId: X2.id, tenantId: tid[B] } });
const maRow = await withTenantContext(tid[A], (tx) => tx.customerAddress.findFirst({ where: { label: "MA" } }));
rec("3 address create ignores body customerId/tenantId", !maRow || (maRow.customerId === X.id && maRow.tenantId === tid[A]), `status ${ma.status}`);
// 4 reviews
const rv = (host: string, ck: string, pid: string) => call(host, `/api/storefront/products/${pid}/reviews`, { method: "POST", cookie: ck, body: { rating: 5, body: "Great product, works well for my farm every season." } });
const r1 = await rv(A, X.cookie, prod[B]); rec("4 review foreign-tenant product -> 404", r1.status === 404, `${r1.status} ${r1.text.slice(0, 80)}`);
const r2 = await rv(A, X.cookie, prod[A]); rec("4 review own delivered order -> 201", r2.status === 201, `${r2.status} ${r2.text.slice(0, 80)}`);
const r3 = await rv(A, X2.cookie, prod[A]); rec("4 X2 review own delivered order -> 201", r3.status === 201, `${r3.status}`);
const revs = await withTenantContext(tid[A], (tx) => tx.productReview.findMany({ where: { productId: prod[A] }, select: { customerId: true, orderId: true } }));
rec("4 each review bound to its author's own order", revs.length > 0 && revs.every((r) => (r.customerId === X.id && r.orderId === OX.id) || (r.customerId === X2.id && r.orderId === OX2.id)), JSON.stringify(revs).slice(0, 160));
const r4 = await rv(B, X.cookie, prod[B]); rec("4 X cookie on host B rejected", r4.status === 401, `${r4.status}`);
X.cookie = (await call(A, "/api/customer/login", { method: "POST", body: { email: X.email, password: X.pw } })).cookie!;
// 5 field officer reveal
const lA = await withTenantContext(tid[A], (tx) => tx.officerTenantListing.findFirst({ where: { tenantId: tid[A] }, select: { id: true } }));
const lB = await withTenantContext(tid[B], (tx) => tx.officerTenantListing.findFirst({ where: { tenantId: tid[B] }, select: { id: true } }));
if (lA && lB) {
  const c1 = await call(A, `/api/storefront/field-officers/${lB.id}/reveal-contact`, { method: "POST", cookie: X.cookie, body: {} });
  const c2 = await call(B, `/api/storefront/field-officers/${lA.id}/reveal-contact`, { method: "POST", body: {} });
  rec("5 reveal B listing on host A -> 404/403 and no phone", [404, 403].includes(c1.status) && !c1.text.includes('"phone":"'), `${c1.status} ${c1.text.slice(0, 80)}`);
  rec("5 reveal A listing on host B (guest) -> 404/403", [404, 403].includes(c2.status), `${c2.status}`);
  const c3 = await call(A, `/api/storefront/field-officers/${lA.id}/reveal-contact`, { method: "POST", cookie: X.cookie, body: {} });
  rec("5 control own-tenant reveal answers", [200, 403, 404].includes(c3.status), `${c3.status} (feature gate may hide it)`);
} else rec("5 field officer reveal", true, `SKIPPED no listings on clones A=${!!lA} B=${!!lB}`);
// 6 newsletter
const subRaw = generateHashedToken();
const sA = await withTenantContext(tid[A], (tx) => tx.newsletterSubscriber.create({ data: { tenantId: tid[A], email: `nl.a.${rnd}@example.test`, status: "pending", consentText: "t", confirmTokenHash: subRaw.hashed, confirmExpiresAt: new Date(Date.now() + 3600e3) } as any }));
const sB = await withTenantContext(tid[B], (tx) => tx.newsletterSubscriber.create({ data: { tenantId: tid[B], email: `nl.b.${rnd}@example.test`, status: "confirmed", consentText: "t", confirmedAt: new Date() } as any }));
const cx = await call(B, "/api/storefront/newsletter/confirm", { method: "POST", body: { token: subRaw.rawToken } });
const sAafter = await withTenantContext(tid[A], (tx) => tx.newsletterSubscriber.findUnique({ where: { id: sA.id } }));
rec("6 A confirm token on host B rejected, A row still pending", cx.status === 400 && sAafter?.status === "pending", `${cx.status} status=${sAafter?.status}`);
const ux = await call(A, "/api/storefront/newsletter/unsubscribe", { method: "POST", body: { token: signUnsubscribeToken(tid[B], sB.id) } });
const sBafter = await withTenantContext(tid[B], (tx) => tx.newsletterSubscriber.findUnique({ where: { id: sB.id } }));
rec("6 B unsubscribe token on host A cannot unsubscribe B", sBafter?.status === "confirmed", `${ux.status} status=${sBafter?.status}`);
const forged = await call(B, "/api/storefront/newsletter/unsubscribe", { method: "POST", body: { token: sB.id + ".deadbeef" } });
const sBafter2 = await withTenantContext(tid[B], (tx) => tx.newsletterSubscriber.findUnique({ where: { id: sB.id } }));
rec("6 forged unsubscribe mac rejected", sBafter2?.status === "confirmed", `${forged.status}`);
const cok = await call(A, "/api/storefront/newsletter/confirm", { method: "POST", body: { token: subRaw.rawToken } });
rec("6 control: right host confirm 200", cok.status === 200, `${cok.status}`);
const re = await call(A, "/api/storefront/newsletter/confirm", { method: "POST", body: { token: subRaw.rawToken } });
rec("6 confirm token single-use", re.status === 400, `${re.status}`);
// 7 stock watch
const wA = await withTenantContext(tid[A], (tx) => tx.stockWatch.create({ data: { tenantId: tid[A], customerId: X.id, productId: prod[A] } as any }));
const wB = await withTenantContext(tid[B], (tx) => tx.stockWatch.create({ data: { tenantId: tid[B], customerId: Y.id, productId: prod[B] } as any }));
const tokA = signStockWatchToken(tid[A], wA.id);
const tamper = tokA.slice(0, -2) + (tokA.endsWith("aa") ? "bb" : "aa");
const tr = await call(A, `/api/storefront/stock-watch/cancel?token=${encodeURIComponent(tamper)}`);
const wAstill = await withTenantContext(tid[A], (tx) => tx.stockWatch.findUnique({ where: { id: wA.id } }));
rec("7 tampered stock-watch token rejected, watch intact", tr.status === 400 && !!wAstill, `${tr.status}`);
const wrongTenant = signStockWatchToken(tid[A], wB.id);
await call(B, `/api/storefront/stock-watch/cancel?token=${encodeURIComponent(wrongTenant)}`);
const wBstill = await withTenantContext(tid[B], (tx) => tx.stockWatch.findUnique({ where: { id: wB.id } }));
rec("7 token for tenant A + B's watch id cannot cancel B's watch", !!wBstill, `exists=${!!wBstill}`);
const ok7 = await call(A, `/api/storefront/stock-watch/cancel?token=${encodeURIComponent(tokA)}`);
rec("7 control valid token cancels", ok7.status === 200, `${ok7.status}`);
// 8 profile routes
let ex = await call(A, "/api/storefront/profile/export", { method: "POST", cookie: X.cookie, body: {} });
if (ex.status === 405) ex = await call(A, "/api/storefront/profile/export", { cookie: X.cookie });
const exT = ex.text;
rec("8 export contains own data only", ex.status === 200 && exT.includes(X.email) && !exT.includes(X2.email) && !exT.includes(Y.email) && !exT.includes(OX2.id) && !exT.includes(OY.id), `${ex.status} len=${exT.length}`);
for (const [p, m] of [["/api/storefront/profile/export", "POST"], ["/api/storefront/profile/addresses", "GET"], ["/api/storefront/profile/security", "POST"], ["/api/storefront/profile/email-change", "POST"], ["/api/storefront/profile/delete-account", "POST"]] as const) {
  const r = await call(A, p, { method: m, body: m === "POST" ? {} : undefined });
  rec(`8 unauthenticated ${m} ${p} 401`, r.status === 401, `${r.status}`);
}
const pg = await call(A, "/profile");
rec("8 /profile unauthenticated redirects", pg.status >= 300 && pg.status < 400, `${pg.status}`);
const ec = await call(A, "/api/storefront/profile/email-change", { method: "POST", cookie: X.cookie, body: { userId: X2.id, newEmail: `hack.${rnd}@example.test`, password: "wrong" } });
const x2row = await withTenantContext(tid[A], (tx) => tx.user.findUnique({ where: { id: X2.id }, select: { email: true } }));
rec("8 email-change cannot target other user via body", x2row?.email === X2.email, `${ec.status}`);
console.log("\nSUMMARY failed:", bad);
await prisma.$disconnect();
