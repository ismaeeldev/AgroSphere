// SF2 additive features, real Neon with TWO throwaway tenants (tag sf2r): address book (limits, single default, promotion, cross-tenant and
// cross-customer isolation, RLS), return requests (eligibility, window, one open request, lifecycle, audit, injected email, no external
// address), store policy parsing, minimum order maths, invoice tax IDs. Purged at the end.
// Run: npx tsx --env-file=.env.local tests/storefront/sf2-addresses-returns-db.test.mts
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const A = await import("../../lib/addresses/server");
const R = await import("../../lib/returns/server");
const P = await import("../../lib/store-policies/shared");
const { renderInvoicePdf } = await import("../../lib/orders/invoice-pdf");

const subA = `sf2ra-${Date.now().toString(36)}`;
const subB = `sf2rb-${Date.now().toString(36)}`;
let pass = 0;
const ok = (n: string) => {
  pass++;
  console.log("ok  " + n);
};
const sent: { to: unknown; subject: string }[] = [];
const send = async (p: { to: string | string[]; subject: string; html: string }) => {
  sent.push({ to: p.to, subject: p.subject });
};
const addr = (n: string) => ({ label: n, isDefault: false, address: { fullName: "Sf2 " + n, phone: "+10000000000", line1: `${n} Rd`, line2: "", city: "Town", region: "", postalCode: "", country: "US" } });

try {
  // ---- pure rules ----
  assert.deepEqual(P.belowMinimumOrder(40, 50), { below: true, shortBy: 10 });
  assert.equal(P.belowMinimumOrder(50, 50).below, false);
  assert.equal(P.belowMinimumOrder(1, null).below, false);
  assert.equal(P.parsePolicyInput({ minimumOrderAmount: "12.345" }).ok, false);
  const pol = P.parsePolicyInput({ deliveryLeadTime: " 2-4 days ", minimumOrderAmount: "25", returnWindowDays: "10", taxId: "GST 12-345", returnsPolicy: "Be kind" });
  assert.ok(pol.ok && pol.data.minimumOrderAmount === 25 && pol.data.returnWindowDays === 10 && pol.data.deliveryLeadTime === "2-4 days");
  assert.equal(P.parsePolicyInput({ taxId: "<script>" }).ok, false);
  assert.equal(P.parsePolicyInput({ bogus: 1 }).ok, false);
  const now = new Date("2026-06-30T00:00:00Z");
  const base = { status: "delivered", createdAt: new Date("2026-06-25T00:00:00Z"), now, windowDays: 14 as number | null, hasPolicy: true, hasOpenRequest: false };
  assert.equal(P.returnEligibility(base).ok, true);
  assert.deepEqual(P.returnEligibility({ ...base, windowDays: 3 }), { ok: false, reason: "window" });
  assert.deepEqual(P.returnEligibility({ ...base, windowDays: 0 }), { ok: false, reason: "disabled" });
  assert.deepEqual(P.returnEligibility({ ...base, windowDays: null, hasPolicy: false }), { ok: false, reason: "disabled" });
  assert.deepEqual(P.returnEligibility({ ...base, status: "processing" }), { ok: false, reason: "status" });
  assert.deepEqual(P.returnEligibility({ ...base, hasOpenRequest: true }), { ok: false, reason: "open_exists" });
  assert.equal(P.parseReturnInput({ reason: "other", note: "x" }).ok, false);
  assert.equal(P.parseReturnInput({ reason: "damaged" }).ok, true);
  ok("pure rules: minimum order, policy parsing, return eligibility, return input");

  const pdf = renderInvoicePdf({ orderId: "o1", invoiceNumber: 1, createdAt: now.toISOString(), status: "delivered", currency: "USD", subtotal: 10, discountAmount: 0, tax: 1, total: 11, refundedAmount: 0, tenantName: "T", primaryColor: "#1B5E20", supportEmail: null, customerName: "C", customerEmail: "c@x.invalid", shippingAddress: {}, sellerTaxId: "GST-SELLER-77", customerTaxId: "GST-BUYER-88", lines: [{ name: "Thing", quantity: 1, price: 10 }] });
  const { inflateSync } = await import("node:zlib");
  const raw = pdf.toString("latin1");
  let text = "";
  for (const m of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    try {
      const ops = inflateSync(Buffer.from(m[1], "latin1")).toString("latin1");
      for (const h of ops.matchAll(/<([0-9a-f]+)> Tj/g)) text += Buffer.from(h[1], "hex").toString("latin1") + "\n";
    } catch {
      /* not a flate stream */
    }
  }
  assert.ok(text.includes("GST-SELLER-77") && text.includes("GST-BUYER-88"), "invoice prints both tax IDs");
  ok("invoice prints the store tax ID and the customer tax ID");

  const { tenantId: TA } = await provisionDemoTenant({ subdomain: subA, trigger: "test" });
  const { tenantId: TB } = await provisionDemoTenant({ subdomain: subB, trigger: "test" });
  const custA = await withTenantContext(TA, (tx) => tx.user.findMany({ where: { tenantId: TA, roles: { has: "customer" } }, select: { id: true, name: true, email: true }, take: 2 }));
  const custB = await withTenantContext(TB, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: TB, roles: { has: "customer" } }, select: { id: true } }));
  const [c1, c2] = custA;
  assert.ok(c1 && c2);

  // ---- address book ----
  const first = await A.createAddress(TA, c1.id, { ...addr("One"), isDefault: false });
  assert.ok(first.ok && first.address.isDefault, "the first address becomes the default");
  const second = await A.createAddress(TA, c1.id, { ...addr("Two"), isDefault: true });
  assert.ok(second.ok && second.address.isDefault);
  let list = await A.listAddresses(TA, c1.id);
  assert.equal(list.filter((a) => a.isDefault).length, 1, "exactly one default");
  assert.equal(list[0].label, "Two");
  const setBack = await A.setDefaultAddress(TA, c1.id, first.ok ? first.address.id : "");
  assert.ok(setBack.ok);
  list = await A.listAddresses(TA, c1.id);
  assert.equal(list.find((a) => a.isDefault)?.label, "One");
  // another customer of the same tenant cannot touch it
  const secondId = second.ok ? second.address.id : "";
  assert.equal((await A.updateAddress(TA, c2.id, secondId, addr("Hack"))).ok, false);
  assert.equal((await A.deleteAddress(TA, c2.id, secondId)).ok, false);
  assert.equal((await A.listAddresses(TA, c2.id)).length, 0);
  // another tenant (RLS) sees nothing and cannot update
  assert.equal((await A.listAddresses(TB, c1.id)).length, 0);
  const rls = await withTenantContext(TB, (tx) => tx.customerAddress.count());
  assert.equal(rls, 0, "RLS hides tenant A addresses from tenant B");
  assert.equal((await A.updateAddress(TB, c1.id, secondId, addr("Hack"))).ok, false);
  // deleting the default promotes another
  const delDefault = await A.deleteAddress(TA, c1.id, first.ok ? first.address.id : "");
  assert.ok(delDefault.ok);
  list = await A.listAddresses(TA, c1.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].isDefault, true);
  // cap
  for (let i = 0; i < A.MAX_ADDRESSES - 1; i++) assert.ok((await A.createAddress(TA, c1.id, addr("Fill" + i))).ok);
  const over = await A.createAddress(TA, c1.id, addr("Over"));
  assert.deepEqual(over, { ok: false, error: "limit_reached" });
  // two defaults are impossible at the database level
  await assert.rejects(() => withTenantContext(TA, (tx) => tx.customerAddress.updateMany({ where: { tenantId: TA, customerId: c1.id }, data: { isDefault: true } })));
  assert.equal(A.parseAddressInput({ ...addr("x").address, label: "y".repeat(50) }).ok, false);
  assert.equal(A.parseAddressInput({ fullName: "" }).ok, false);
  ok("address book: first is default, one default, promotion on delete, cap 10, other customer / other tenant / RLS isolation, DB-level single default");

  // ---- returns ----
  await prisma.tenant.update({ where: { id: TA }, data: { returnsPolicy: "Returns accepted.", returnWindowDays: 14 } });
  const mk = (status: "delivered" | "processing", ageDays: number) =>
    withTenantContext(TA, (tx) =>
      tx.order.create({
        data: { tenantId: TA, customerId: c1.id, status, subtotal: 10, tax: 0, total: 10, currency: "USD", applicationFeeAmount: 0, shippingAddress: {}, createdAt: new Date(Date.now() - ageDays * 86_400_000), items: { create: [] } },
        select: { id: true },
      })
    );
  const delivered = await mk("delivered", 2);
  const old = await mk("delivered", 40);
  const early = await mk("processing", 1);
  const cust1 = { id: c1.id, name: c1.name, email: `sf2-${subA}@sf2.invalid` };
  assert.deepEqual(await R.createReturnRequest(TA, cust1, early.id, { reason: "damaged", note: "" }, { send }), { ok: false, error: "not_eligible", reason: "status" });
  assert.deepEqual(await R.createReturnRequest(TA, cust1, old.id, { reason: "damaged", note: "" }, { send }), { ok: false, error: "not_eligible", reason: "window" });
  assert.deepEqual(await R.createReturnRequest(TA, { ...cust1, id: c2.id }, delivered.id, { reason: "damaged", note: "" }, { send }), { ok: false, error: "not_found" });
  const created = await R.createReturnRequest(TA, cust1, delivered.id, { reason: "damaged", note: "leaking cap" }, { send });
  assert.ok(created.ok);
  const dup = await R.createReturnRequest(TA, cust1, delivered.id, { reason: "damaged", note: "" }, { send });
  assert.deepEqual(dup, { ok: false, error: "open_exists" });
  assert.ok(sent.some((m) => String(m.to).includes("sf2.invalid") && /received your return request/.test(m.subject)), "customer acknowledgement sent");
  assert.ok(sent.every((m) => !/gmail|yahoo|outlook|hotmail/i.test(String(m.to))), "no real mailbox addressed");
  const state = await R.getReturnState(TA, c1.id, delivered.id);
  assert.equal(state.latest?.status, "new");
  assert.equal(state.eligibility.ok, false);
  const queue = await R.listReturnRequests(TA, "new");
  assert.equal(queue.length, 1);
  assert.equal(queue[0].orderNumber.startsWith("#") || queue[0].orderNumber.length > 3, true);
  assert.equal((await R.listReturnRequests(TB, null)).length, 0, "tenant B queue is empty (RLS)");
  const actor = { id: "staff1", nameSnapshot: "Staff" };
  const bad = await R.resolveReturnRequest(TA, actor, created.ok ? created.id : "", { status: "refunded" }, { send });
  assert.ok(!bad.ok && bad.error === "invalid_transition");
  const mailsBefore = sent.length;
  const appr = await R.resolveReturnRequest(TA, actor, created.ok ? created.id : "", { status: "approved", staffNote: "Send it back" }, { send });
  assert.ok(appr.ok && appr.row.status === "approved");
  assert.ok(sent.length === mailsBefore + 1 && /approved/.test(sent[sent.length - 1].subject));
  const same = await R.resolveReturnRequest(TA, actor, created.ok ? created.id : "", { status: "approved" }, { send });
  assert.ok(same.ok && sent.length === mailsBefore + 1, "re-approving sends no second email");
  const refd = await R.resolveReturnRequest(TA, actor, created.ok ? created.id : "", { status: "refunded" }, { send });
  assert.ok(refd.ok && refd.row.resolvedAt);
  assert.ok(!(await R.resolveReturnRequest(TA, actor, created.ok ? created.id : "", { status: "approved" }, { send })).ok, "terminal");
  assert.ok(!(await R.resolveReturnRequest(TB, actor, created.ok ? created.id : "", { status: "approved" }, { send })).ok, "tenant B cannot resolve tenant A request");
  const audits = await withTenantContext(TA, (tx) => tx.auditLog.findMany({ where: { tenantId: TA, action: { in: ["return_requested", "return_request_resolved"] } }, select: { action: true } }));
  assert.equal(audits.filter((a) => a.action === "return_requested").length, 1);
  assert.equal(audits.filter((a) => a.action === "return_request_resolved").length, 2);
  // a new request is possible after the earlier one closed (refunded) only if eligibility allows: open index is partial
  const again = await R.createReturnRequest(TA, cust1, delivered.id, { reason: "other", note: "second problem" }, { send });
  assert.ok(again.ok, "a closed request does not block a new one");
  void custB;
  ok("returns: eligibility (status/window/owner), one open request, lifecycle new->approved->refunded with emails + audit, terminal, RLS isolation");
} finally {
  for (const s of [subA, subB]) await deleteThrowawayDemoTenant(s).catch((e) => console.error("cleanup failed", String(e).slice(0, 200)));
  const left = await prisma.tenant.count({ where: { subdomain: { startsWith: "sf2r" } } });
  console.log("leftover sf2r tenants:", left);
  await prisma.$disconnect();
  if (left !== 0) process.exitCode = 1;
}
console.log(`${pass}/4 passed`);
