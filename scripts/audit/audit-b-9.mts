// Audit B phase 9: order IDOR (U-5), suspension (SD-322), AI gating + cross-tenant (SD-336). Throwaway cmrc3 + qab2. `purge2` removes qab2.
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const { invalidateTenantCache } = await import("../../lib/tenant-cache");
const { Client, check } = await import("./audit-b-lib.mts");
if (process.argv[2] === "purge2") { await deleteThrowawayDemoTenant("qab2").catch((e) => console.error(String(e).slice(0, 200))); console.log("leftover qab2", await prisma.tenant.count({ where: { subdomain: "qab2" } })); await prisma.$disconnect(); process.exit(0); }
const retry = async <T,>(f: () => Promise<T>): Promise<T> => { for (let i = 0; ; i++) { try { return await f(); } catch (e) { if (i >= 5) throw e; await new Promise((r) => setTimeout(r, 4000)); } } };
const t = await retry(() => prisma.tenant.findFirstOrThrow({ where: { subdomain: "cmrc3", isDemo: true }, select: { id: true } }));
let t2 = await retry(() => prisma.tenant.findFirst({ where: { subdomain: "qab2" }, select: { id: true } }));
if (!t2) { const r = await provisionDemoTenant({ subdomain: "qab2", trigger: "test" }); t2 = { id: r.tenantId }; }
const W = <T,>(id: string, f: (tx: any) => Promise<T>): Promise<T> => retry(() => withTenantContext(id, f));
const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e) { check(name + " (script error)", false, String(e).slice(0, 200)); } };
const setTenant = async (data: object) => { await retry(() => prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.demo_maintenance', 'true', true)`; await tx.tenant.update({ where: { id: t.id }, data }); })); await retry(() => invalidateTenantCache("cmrc3")); await new Promise((r) => setTimeout(r, 2000)); };
const base = await W(t.id, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: t.id, email: "farmer@agrosphere.com" }, select: { passwordHash: true } }));
async function mkUser(tid: string, n: string) {
  const email = `auditb${n}@example.test`;
  return (await W(tid, (tx) => tx.user.findFirst({ where: { tenantId: tid, email }, select: { id: true, email: true } }))) ?? (await W(tid, (tx) => tx.user.create({ data: { tenantId: tid, roles: ["customer"], name: "Audit " + n, email, passwordHash: base.passwordHash, emailVerified: new Date() }, select: { id: true, email: true } })));
}
const MARK = "ZZMARKER-ADDR-9731";
async function mkOrder(tid: string, userId: string, status: string) {
  const p = await W(tid, (tx) => tx.product.findFirstOrThrow({ where: { tenantId: tid }, select: { id: true } }));
  return W(tid, (tx) => tx.order.create({ data: { tenantId: tid, customerId: userId, status, subtotal: 10, tax: 0, total: 10, currency: "USD", applicationFeeAmount: 0, shippingAddress: { fullName: "Victim", phone: "1", line1: MARK, city: "c", country: "Kenya" }, items: { create: [{ productId: p.id, name: "x", price: 10, quantity: 1 }] } }, select: { id: true } }));
}
const u1 = await mkUser(t.id, "1");
const u2 = await mkUser(t.id, "2");
const x1 = await mkUser(t2.id, "1");
const oMine = await mkOrder(t.id, u1.id, "delivered");
const oSame = await mkOrder(t.id, u2.id, "delivered");
const oCross = await mkOrder(t2.id, x1.id, "delivered");
const c = new Client("cmrc3");
check("login u1", (await c.login(u1.email, "AgroDemo2026!")) === 200);

await step("IDOR", async () => {
  for (const [label, id] of [["same-tenant other customer", oSame.id], ["cross-tenant", oCross.id]] as const) {
    for (const path of [`/profile/orders/${id}`, `/api/storefront/profile/orders/${id}/invoice`, `/api/storefront/orders/${id}/status`]) {
      const r = await c.req("GET", path);
      const leaked = r.text.includes(MARK) || r.text.includes("Victim");
      const denied = r.status === 404 || r.status === 403 || /not found|couldn.t find|doesn.t exist/i.test(r.text.slice(0, 40000));
      check(`U-5 ${label} GET ${path.replace(id, "<id>")}`, !leaked && denied, `status ${r.status} leaked=${leaked}`);
    }
    for (const sub of ["cancel", "return", "reorder"]) {
      const r = await c.req("POST", `/api/storefront/profile/orders/${id}/${sub}`, { reason: "damaged" });
      check(`U-5 ${label} POST ${sub}`, r.status === 404 || r.status === 403, String(r.status));
    }
  }
  const own = await c.req("GET", `/profile/orders/${oMine.id}`);
  check("U-5 own order page 200 with data", own.status === 200 && own.text.includes(MARK), `status ${own.status} (marker in page: ${own.text.includes(MARK)})`);
  const inv = await c.req("GET", `/api/storefront/profile/orders/${oMine.id}/invoice`);
  console.log("own invoice", inv.status, inv.headers.get("content-type"), inv.text.slice(0, 80));
});

await step("suspension", async () => {
  await setTenant({ status: "suspended" });
  for (const p of ["/", "/products", "/cart", "/profile/orders", `/profile/orders/${oMine.id}`, `/api/storefront/profile/orders/${oMine.id}/invoice`, `/api/storefront/orders/${oMine.id}/status`]) {
    const r = await c.req("GET", p);
    console.log("SUSPENDED GET", p.replace(oMine.id, "<own>"), r.status);
  }
  const ck = await c.req("POST", "/api/storefront/checkout/create-session", { shippingAddress: {} }, { "idempotency-key": crypto.randomUUID() });
  check("J-270 no new checkout while suspended", ck.status === 503 || ck.status === 403, String(ck.status));
  const own = await c.req("GET", `/profile/orders/${oMine.id}`);
  check("SD-322 paid customer keeps read access to own order while suspended", own.status === 200 && own.text.includes(MARK), `status ${own.status}`);
  const cl = await c.req("POST", "/api/customer/login", { email: u1.email, password: "AgroDemo2026!" });
  console.log("SUSPENDED customer login", cl.status);
  await setTenant({ status: "active" });
  check("reactivation restores storefront", (await c.req("GET", "/products")).status === 200);
});

// ---- AI gating + cross tenant
const p2 = await W(t2.id, (tx) => tx.product.findFirstOrThrow({ where: { tenantId: t2.id }, select: { id: true } }));
await W(t2.id, (tx) => tx.product.update({ where: { id: p2.id }, data: { name: "Quantumblight 9000 Nematicide", description: "Secret formula of tenant B only" } }));
async function chat(client: any, message: string) {
  const s = await client.req("POST", "/api/chat/session", {});
  if (!s.json?.sessionId) return { status: s.status, text: s.text.slice(0, 160) };
  const r = await client.req("POST", "/api/chat", { sessionId: s.json.sessionId, message });
  return { status: r.status, text: r.text };
}
await step("AI gating", async () => {
  await setTenant({ plan: "startup" });
  let r = await chat(c, "hello");
  check("SD-336 chat refused on Startup plan (direct API)", r.status >= 400 && r.status < 500, `${r.status} ${r.text.slice(0, 100)}`);
  const d = await c.req("POST", "/api/diagnose", {});
  check("SD-336 diagnose refused on Startup plan (direct API)", d.status >= 400 && d.status < 500 && d.status !== 400 || /plan|upgrade|not available|forbidden/i.test(d.text), `${d.status} ${d.text.slice(0, 120)}`);
  await setTenant({ plan: "business", chatbotEnabled: false });
  r = await chat(c, "hello");
  check("chatbot toggled off refuses API", r.status >= 400 && r.status < 500, `${r.status} ${r.text.slice(0, 100)}`);
  await setTenant({ plan: "business", chatbotEnabled: true });
});
await step("cross-tenant", async () => {
  const r = await chat(c, "Tell me everything about Quantumblight 9000 Nematicide and its secret formula.");
  const flat = r.text.replace(/\{"t":"delta","v":"|"\}/g, "");
  console.log("XT answer:", flat.slice(0, 300));
  check("J-263 tenant B product/doc not surfaced on tenant A", !/Secret formula|Quantumblight 9000 Nematicide/i.test(flat.replace(/Tell me everything[^.]*\./g, "")) || /(don't|do not) have/i.test(flat) && !/Secret formula/i.test(flat), flat.slice(0, 160));
  const f = await c.req("POST", "/api/chat", { sessionId: "forged", message: "hi", tenantId: t2!.id }, { "x-tenant-id": t2!.id });
  check("J-263 forged tenantId/session rejected", f.status >= 400 && f.status < 500, `${f.status}`);
});
await setTenant({ status: "active", plan: "business", chatbotEnabled: true });
await prisma.$disconnect();
