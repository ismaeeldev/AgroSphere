// Module 10 DB re-test on the real dev DB (fixture tag r10a, all rows removed at the end): order scoping,
// published-only case studies, email-change token lifecycle, erasure completeness and rollback.
// Run: npx tsx --env-file=.env.local tests/module-retests/module10-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { listCustomerOrders } from "../../lib/profile/orders";
import { getPublishedCase, getPublishedCases, getPublishedTags, getSimilarCases } from "../../lib/storefront/case-studies";
import { consumeEmailChangeToken, requestEmailChange } from "../../lib/profile/email-change";
import { eraseCustomerIdentityTx, DELETED_CUSTOMER_NAME } from "../../lib/profile/delete-account";

const T = process.env.R10A_TENANT || "cmw7mwnam0000wkulyef9fgpu";
const tag = "r10a" + Date.now().toString(36);
const uA = `${tag}_a`, uB = `${tag}_b`;
let other = "";
let prodId = "";
const csPub = `${tag}_cp`, csDraft = `${tag}_cd`;
const ordA = `${tag}_oa`, ordB = `${tag}_ob`;

async function retry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (i >= 2 || !/websocket|ECONN|P2028|timeout|terminated/i.test(String(e))) throw e; }
  }
}

describe("10 DB (tag r10a)", () => {
  it("setup fixtures", async () => {
    await retry(async () => {
      other = (await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "Tenant" WHERE id <> ${T} AND id LIKE 'cm%' LIMIT 1`)[0]?.id ?? "";
      await withTenantContext(T, async (tx) => {
        for (const [id, name] of [[uA, "Fixture A"], [uB, "Fixture B"]]) {
          await tx.user.create({ data: { id, tenantId: T, roles: ["customer"], name, email: `${id}@example.com`, passwordHash: "x" } });
        }
        const p = await tx.product.findFirstOrThrow({ where: { tenantId: T }, select: { id: true } });
        prodId = p.id;
        for (const [id, c, label] of [[ordA, uA, "A"], [ordB, uB, "B"]]) {
          await tx.order.create({
            data: {
              id, tenantId: T, customerId: c, subtotal: 10, tax: 1, total: 11, applicationFeeAmount: 0.05,
              shippingAddress: { fullName: `Name ${label}`, phone: "123", line1: "1 Road", city: "X", country: "PK" },
              items: { create: [{ productId: prodId, name: "p", price: 10, quantity: 1 }] },
            },
          });
        }
        for (const [id, pub, tags] of [[csPub, true, [tag]], [csDraft, false, [tag]]] as const) {
          await tx.caseStudy.create({ data: { id, tenantId: T, crop: "Wheat", location: "Loc", problem: "p", yieldIncrease: "+10%", beforeImageUrl: "https://example.invalid/b.jpg", afterImageUrl: "https://example.invalid/a.jpg", isPublished: pub, publishedAt: pub ? new Date() : null, tags: [...tags] } });
        }
      });
    });
    assert.ok(other, "need a second tenant");
  });

  it("orders scoped to the customer", async () => {
    const a = await retry(() => listCustomerOrders(T, uA));
    assert.deepEqual(a.map((o) => o.id), [ordA]);
    assert.equal(a[0].itemCount, 1);
    assert.deepEqual((await listCustomerOrders(other, uA)), []);
  });

  it("case studies: draft isolation, cross-tenant 404, tags and similar", async () => {
    assert.ok(await getPublishedCase(T, csPub));
    assert.equal(await getPublishedCase(T, csDraft), null);
    assert.equal(await getPublishedCase(other, csPub), null);
    assert.equal(await getPublishedCase(T, "x".repeat(65)), null);
    const cards = await getPublishedCases(T, tag);
    assert.deepEqual(cards.map((c) => c.id), [csPub]);
    assert.ok((await getPublishedTags(T)).includes(tag));
    assert.ok(!(await getSimilarCases(T, { id: csPub, tags: [tag], crop: "Wheat" })).some((c) => c.id === csDraft));
    assert.equal((await getPublishedCases(other, tag)).length, 0);
  });

  it("email change: same/exists/supersede/consume/reuse/expired/taken", async () => {
    assert.deepEqual(await requestEmailChange(T, uA, `${uA}@example.com`, `${uA}@EXAMPLE.com`), { ok: false, reason: "same" });
    assert.deepEqual(await requestEmailChange(T, uA, `${uA}@example.com`, `${uB}@example.com`), { ok: false, reason: "exists" });
    const r1 = await requestEmailChange(T, uA, `${uA}@example.com`, `${tag}_new1@example.com`);
    const r2 = await requestEmailChange(T, uA, `${uA}@example.com`, `${tag}_new2@example.com`);
    assert.ok(r1.ok && r2.ok);
    if (!r1.ok || !r2.ok) return;
    assert.equal((await consumeEmailChangeToken(T, r1.rawToken)).ok, false, "superseded token is dead");
    assert.equal((await consumeEmailChangeToken(other, r2.rawToken)).ok, false, "other tenant cannot consume");
    const ok = await consumeEmailChangeToken(T, r2.rawToken);
    assert.deepEqual(ok, { ok: true, newEmail: `${tag}_new2@example.com` });
    assert.deepEqual(await consumeEmailChangeToken(T, r2.rawToken), { ok: false, reason: "used" });
    // taken: B's email changed to what A holds meanwhile
    const r3 = await requestEmailChange(T, uB, `${uB}@example.com`, `${tag}_new3@example.com`);
    assert.ok(r3.ok);
    await withTenantContext(T, (tx) => tx.user.update({ where: { id: uA }, data: { email: `${tag}_new3@example.com` } }));
    if (r3.ok) assert.deepEqual(await consumeEmailChangeToken(T, r3.rawToken), { ok: false, reason: "taken" });
    await withTenantContext(T, (tx) => tx.user.update({ where: { id: uA }, data: { email: `${uA}@example.com` } }));
    assert.deepEqual(await consumeEmailChangeToken(T, "nope"), { ok: false, reason: "invalid" });
  });

  it("erasure: injected failure rolls back; real run scrubs A only", async () => {
    await assert.rejects(() => withTenantContext(T, (tx) => eraseCustomerIdentityTx(tx, T, uA, { failAt: "chat" })), /injected/);
    const still = await withTenantContext(T, (tx) => tx.user.findUniqueOrThrow({ where: { id: uA }, select: { name: true } }));
    assert.equal(still.name, "Fixture A");
    await withTenantContext(T, (tx) => eraseCustomerIdentityTx(tx, T, uA));
    const { u, o, oB } = await withTenantContext(T, async (tx) => ({
      u: await tx.user.findUniqueOrThrow({ where: { id: uA }, select: { name: true, email: true, passwordHash: true } }),
      o: await tx.order.findUniqueOrThrow({ where: { id: ordA }, select: { shippingAddress: true, total: true } }),
      oB: await tx.order.findUniqueOrThrow({ where: { id: ordB }, select: { shippingAddress: true } }),
    }));
    assert.equal(u.name, DELETED_CUSTOMER_NAME);
    assert.match(u.email, /anonymized\.invalid$/);
    assert.equal(u.passwordHash, null);
    assert.equal((o.shippingAddress as { fullName: string; line1: string; country: string }).fullName, DELETED_CUSTOMER_NAME);
    assert.equal((o.shippingAddress as { line1: string }).line1, "");
    assert.equal((o.shippingAddress as { country: string }).country, "PK");
    assert.equal(Number(o.total), 11);
    assert.equal((oB.shippingAddress as { fullName: string }).fullName, "Name B");
  });

  after(async () => {
    await retry(() => withTenantContext(T, async (tx) => {
      await tx.emailVerificationToken.deleteMany({ where: { userId: { in: [uA, uB] } } });
      await tx.orderItem.deleteMany({ where: { orderId: { in: [ordA, ordB] } } });
      await tx.order.deleteMany({ where: { id: { in: [ordA, ordB] } } });
      await tx.caseStudy.deleteMany({ where: { id: { in: [csPub, csDraft] } } });
      await tx.user.deleteMany({ where: { id: { in: [uA, uB] } } });
    })).catch((e) => console.error("cleanup problem", String(e).slice(0, 200)));
    await prisma.$disconnect();
  });
});
