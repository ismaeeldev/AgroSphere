// Audit C3 gap closure: state machines not covered before. Real Neon, THROWAWAY tenants (tag auda), purged at the end. Resend is captured, never sent.
//  1. customer account deletion (order_confirmation_email outbox scrub, double submit, sessions, addresses/newsletter)
//  2. moderation items (illegal transitions, reopen/resolve idempotency, concurrency)
//  3. ProductImport rejected-rows download isolation (route level)
//  4. newsletter states (pending/confirmed/unsubscribed replay, cross-tenant tokens)
// Run: npx tsx --env-file=.env.local tests/audit/audit-c3-state-machines-db.test.mts
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { actAs, installSessionStub } from "../helpers/r12i.mts";

installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { deleteCustomerAccount, DELETED_CUSTOMER_NAME } = await import("../../lib/profile/delete-account");
const mod = await import("../../lib/moderation/queue");
const nl = await import("../../lib/newsletter/service");
const { createHash } = await import("node:crypto");

const emails = await H.captureEmails();
const a = await H.seedTenant("business", [10], [50]);
const b = await H.seedTenant("business", [10], [50]);
let failures = 0;
const check = async (name: string, fn: () => Promise<void>) => {
  try {
    await fn();
    console.log("  ok  ", name);
  } catch (e) {
    failures++;
    console.log("  FAIL", name, String((e as Error).stack).split(/\r?\n/).slice(0, 22).join(" | "));
  }
};
try {
  // ---------------------------------------------------------------- 1. account deletion
  await check("erasure: order_confirmation_email outbox rows carry no PII afterwards (and are not retried to the erased address)", async () => {
    const email = `${a.c1}@audita.invalid`;
    const o = await H.mkOrder(a, a.c1, [[0, 1]], { status: "delivered" });
    const payload = { orderId: o.id, customerEmail: email, customerName: "Real Name", shippingAddress: { fullName: "Real Name", line1: "1 Secret St", phone: "+1555" }, items: [] };
    await withTenantContext(a.T, async (tx) => {
      await tx.notificationOutbox.create({ data: { tenantId: a.T, kind: "order_confirmation_email", dedupeKey: `order-confirmation:${o.id}`, payload, status: "pending" } });
      await tx.customerAddress.create({ data: { tenantId: a.T, customerId: a.c1, fullName: "Real Name", phone: "+1555", line1: "1 Secret St", city: "X", country: "US" } as never });
      await tx.newsletterSubscriber.create({ data: { tenantId: a.T, email, status: "confirmed", consentText: "c" } });
      await tx.session.create({ data: { sessionToken: `${H.TAG}tok${a.sub}`, userId: a.c1, expires: new Date(Date.now() + 3600_000) } as never }).catch(() => undefined);
    });
    // wrong confirmation first: nothing changes
    assert.deepEqual(await deleteCustomerAccount(a.T, a.c1, email.toUpperCase()), { ok: false, reason: "mismatch" });
    assert.deepEqual(await H.retrying(() => deleteCustomerAccount(a.T, a.c1, email)), { ok: true });
    const after = await withTenantContext(a.T, async (tx) => ({
      u: await tx.user.findUniqueOrThrow({ where: { id: a.c1 }, select: { name: true, email: true, passwordHash: true, sessionVersion: true } }),
      outbox: await tx.notificationOutbox.findMany({ where: { tenantId: a.T, kind: "order_confirmation_email" } }),
      addr: await tx.customerAddress.count({ where: { customerId: a.c1 } }),
      news: await tx.newsletterSubscriber.count({ where: { tenantId: a.T, email } }),
      sess: await tx.session.count({ where: { userId: a.c1 } }),
      ord: await tx.order.findUniqueOrThrow({ where: { id: o.id }, select: { total: true, shippingAddress: true } }),
    }));
    assert.equal(after.u.name, DELETED_CUSTOMER_NAME);
    assert.equal(after.addr, 0);
    assert.equal(after.news, 0);
    assert.equal(after.sess, 0);
    assert.equal(Number(after.ord.total), 10);
    const leaked = JSON.stringify(after.outbox.map((r) => ({ s: r.status, p: r.payload })));
    assert.ok(!/Real Name|Secret St|audita\.invalid|\+1555/.test(leaked), `PII left in order_confirmation_email outbox: ${leaked}`);
    assert.equal(after.outbox.filter((r) => r.status === "pending").length, 0, "a pending confirmation mail would still be sent to the erased address");
  });

  await check("erasure: concurrent double submit -> exactly one audit row, no throw, second is ok-or-mismatch", async () => {
    const email = `${a.c2}@audita.invalid`;
    const rs = await Promise.all([H.retrying(() => deleteCustomerAccount(a.T, a.c2, email)), H.retrying(() => deleteCustomerAccount(a.T, a.c2, email))]);
    assert.ok(rs.every((r) => r.ok || r.reason === "mismatch"), JSON.stringify(rs));
    const logs = await withTenantContext(a.T, (tx) => tx.auditLog.count({ where: { tenantId: a.T, action: "CUSTOMER_ACCOUNT_ERASED", targetId: a.c2 } }));
    assert.equal(logs, 1, `${logs} erasure audit rows for one account`);
    // replay after the fact: the old email no longer matches the tombstone
    assert.deepEqual(await deleteCustomerAccount(a.T, a.c2, email), { ok: false, reason: "mismatch" });
    assert.deepEqual(await deleteCustomerAccount(a.T, "nope-" + a.sub, email), { ok: false, reason: "not_found" });
    assert.deepEqual(await deleteCustomerAccount(b.T, a.c1, email), { ok: false, reason: "not_found" }, "tenant B cannot erase tenant A user");
  });

  // ---------------------------------------------------------------- 2. moderation
  const actor = { id: null, name: "audit-c3" };
  const newItem = async (contentType: "chat_response" | "case_study" | "document", status: "flagged" | "pending_review" = "flagged", extra: Record<string, unknown> = {}) => {
    let subject: Record<string, unknown> = { ...extra };
    if (contentType === "chat_response") subject = { contentSnapshot: "snap", ...extra };
    if (contentType === "case_study" && !extra.caseStudyId) {
      const cs = await withTenantContext(a.T, (tx) => tx.caseStudy.create({ data: { tenantId: a.T, crop: "c", location: "l" }, select: { id: true } }));
      subject = { caseStudyId: cs.id, ...extra };
    }
    if (contentType === "document" && !extra.documentId) {
      const d = await withTenantContext(a.T, (tx) => tx.tenantDocument.create({ data: { tenantId: a.T, fileName: "y.pdf", fileUrl: "https://example.invalid/y", uploadedBy: a.owner, status: "pending_review" }, select: { id: true } }));
      subject = { documentId: d.id, ...extra };
    }
    const r = await withPlatformContext((tx) => tx.moderationItem.create({ data: { tenantId: a.T, contentType, status, reason: "r", ...subject } as never, select: { id: true } }));
    return r.id;
  };
  await check("moderation: illegal action per content type is 400, and leaves the item open", async () => {
    const chat = await newItem("chat_response");
    for (const act of ["approve", "reject"] as const) assert.equal((await mod.resolveModerationItem(chat, act, actor, "a valid reason here")) .ok, false);
    const r = await mod.resolveModerationItem(chat, "approve", actor, null);
    assert.ok(!r.ok && r.code === "invalid_action");
    const cs = await newItem("case_study");
    const e = await mod.resolveModerationItem(cs, "escalate", actor, null);
    assert.ok(!e.ok && e.code === "invalid_action", "escalate is chat-only");
    const doc = await newItem("document", "pending_review");
    const d = await mod.resolveModerationItem(doc, "dismiss", actor, null);
    assert.ok(!d.ok && d.code === "invalid_action");
    await assert.rejects(() => mod.resolveModerationItem(doc, "reject", actor, "short"), /invalid_reason/);
    const st = await withPlatformContext((tx) => tx.moderationItem.findMany({ where: { id: { in: [chat, cs, doc] } }, select: { status: true } }));
    assert.deepEqual(st.map((s) => s.status).sort(), ["flagged", "flagged", "pending_review"]);
    assert.ok(!(await mod.resolveModerationItem("nope", "dismiss", actor, null)).ok);
  });
  await check("moderation: resolve is idempotent under concurrency (1 winner, 1 audit row), reopen works once, re-resolve works", async () => {
    const id = await newItem("chat_response");
    const rs = await Promise.all(Array.from({ length: 4 }, () => mod.resolveModerationItem(id, "dismiss", actor, null)));
    assert.equal(rs.filter((r) => r.ok).length, 1, JSON.stringify(rs));
    assert.ok(rs.filter((r) => !r.ok).every((r) => !r.ok && r.code === "already_resolved" && r.status === 409));
    const audits = () => withPlatformContext((tx) => tx.auditLog.count({ where: { targetId: id, targetType: "ModerationItem" } }));
    assert.equal(await audits(), 1);
    const ro = await Promise.all([mod.reopenModerationItem(id, actor), mod.reopenModerationItem(id, actor), mod.reopenModerationItem(id, actor)]);
    assert.equal(ro.filter((r) => r.ok).length, 1, JSON.stringify(ro));
    assert.ok(ro.filter((r) => !r.ok).every((r) => !r.ok && r.code === "already_open"));
    assert.equal(await audits(), 2, "one resolve + one reopen audit row");
    assert.equal((await mod.resolveModerationItem(id, "acknowledge", actor, null)).ok, true);
    // resolve vs reopen race: never leaves a resolved item with resolvedAt null or an open one with resolvedAt set
    const [x, y] = await Promise.all([mod.resolveModerationItem(id, "dismiss", actor, null), mod.reopenModerationItem(id, actor)]);
    const row = await withPlatformContext((tx) => tx.moderationItem.findUniqueOrThrow({ where: { id } }));
    const open = row.status === "flagged" || row.status === "pending_review";
    assert.equal(open, row.resolvedAt === null, `inconsistent row ${row.status} resolvedAt=${row.resolvedAt} (resolve ${JSON.stringify(x)} reopen ${JSON.stringify(y)})`);
    // documents and open items cannot be reopened
    const doc = await newItem("document", "pending_review");
    const rd = await mod.reopenModerationItem(doc, actor);
    assert.ok(!rd.ok && rd.code === "already_open");
    await withPlatformContext((tx) => tx.moderationItem.update({ where: { id: doc }, data: { status: "approved", resolvedAt: new Date() } }));
    const rd2 = await mod.reopenModerationItem(doc, actor);
    assert.ok(!rd2.ok && rd2.code === "not_reopenable");
  });
  await check("moderation: document approve/reject race -> exactly one decision; document state matches the winner", async () => {
    const d = await withTenantContext(a.T, (tx) => tx.tenantDocument.create({ data: { tenantId: a.T, fileName: "x.pdf", fileUrl: "https://example.invalid/x", uploadedBy: a.owner, status: "pending_review" }, select: { id: true } }));
    const id = await newItem("document", "pending_review", { documentId: d.id });
    const rs = await Promise.all([mod.resolveModerationItem(id, "approve", actor, null), mod.resolveModerationItem(id, "reject", actor, "this is a long enough reason", { mail: (async () => true) as never })]);
    assert.equal(rs.filter((r) => r.ok).length, 1, JSON.stringify(rs));
    const [item, doc] = await Promise.all([withPlatformContext((tx) => tx.moderationItem.findUniqueOrThrow({ where: { id } })), withTenantContext(a.T, (tx) => tx.tenantDocument.findUniqueOrThrow({ where: { id: d.id } }))]);
    assert.equal(item.status === "approved" ? "ready" : "rejected", doc.status, `item ${item.status} but document ${doc.status}`);
  });

  // ---------------------------------------------------------------- 3. rejected rows download
  await check("import rejected-rows download: other tenant's job id -> 404, own -> CSV with formula guard, no rows of other tenant", async () => {
    const mk = async (fx: typeof a, marker: string) =>
      withTenantContext(fx.T, async (tx) => {
        const j = await tx.productImportJob.create({ data: { tenantId: fx.T, fileName: "f.csv", fileSizeBytes: 1, fileHash: "h", headers: ["name", "price"], totalRows: 1, status: "completed", failedCount: 1, processedCount: 1 } });
        await tx.productImportRow.create({ data: { jobId: j.id, tenantId: fx.T, rowNumber: 1, cells: [marker, "5"], rowHash: "x" + j.id, status: "failed", failureCode: "invalid_row", failureReason: "bad" } });
        return j.id;
      });
    const ja = await mk(a, "=HYPERLINK(\"http://evil\")");
    const jb = await mk(b, "TENANT-B-SECRET");
    const route = await import("../../app/api/dashboard/products/import/[id]/rejected/route");
    const get = async (fx: typeof a, id: string) => {
      actAs({ id: fx.owner, tenantId: fx.T, roles: ["tenant_owner"] });
      const req = new NextRequest(`http://${fx.sub}.localhost:3000/api/x`, { headers: { "x-tenant-id": fx.T, "x-tenant-subdomain": fx.sub } });
      const res = await (route.GET as never as (r: NextRequest, c: unknown) => Promise<Response>)(req, { params: Promise.resolve({ id }) });
      return { status: res.status, text: await res.text() };
    };
    const own = await get(a, ja);
    assert.equal(own.status, 200);
    assert.ok(!own.text.includes("TENANT-B-SECRET"));
    assert.ok(/'=HYPERLINK|"'=HYPERLINK/.test(own.text), "formula cell must be neutralised: " + own.text.slice(0, 200));
    const cross = await get(a, jb);
    assert.equal(cross.status, 404, "tenant A must not read tenant B's rejected rows");
    assert.ok(!cross.text.includes("TENANT-B-SECRET"));
    const nonexist = await get(a, "x".repeat(40));
    assert.equal(nonexist.status, 404);
    actAs({ id: a.c1, tenantId: a.T, roles: ["customer"] });
    const req = new NextRequest(`http://${a.sub}.localhost:3000/api/x`, { headers: { "x-tenant-id": a.T, "x-tenant-subdomain": a.sub } });
    const res = await (route.GET as never as (r: NextRequest, c: unknown) => Promise<Response>)(req, { params: Promise.resolve({ id: ja }) });
    assert.ok([401, 403, 307].includes(res.status), `customer role got ${res.status}`);
  });

  // ---------------------------------------------------------------- 4. newsletter
  await check("newsletter: pending -> confirmed -> unsubscribed -> resubscribe; replays and cross-tenant tokens", async () => {
    const mail = `nl-${a.sub}@example.test`;
    const ctx = (fx: typeof a) => ({ tenantId: fx.T, subdomain: fx.sub, storeName: "S", ip: "1.2.3.4", email: mail });
    // capture the raw token by intercepting the sent email
    const rawFrom = (html: string) => decodeURIComponent(/token=([^"&]+)/.exec(html)![1]);
    assert.equal((await nl.subscribeToNewsletter(ctx(a))).mailed, true);
    const tok1 = rawFrom(emails[emails.length - 1].html);
    // cooldown: a second subscribe within a minute sends nothing and keeps the first token valid
    assert.equal((await nl.subscribeToNewsletter(ctx(a))).mailed, false);
    // same address on tenant B is an independent row; A's token does not confirm on B
    assert.equal((await nl.subscribeToNewsletter(ctx(b))).mailed, true);
    assert.deepEqual(await nl.confirmNewsletter(b.T, tok1), { ok: false, reason: "invalid" });
    const [c1, c2] = await Promise.all([nl.confirmNewsletter(a.T, tok1), nl.confirmNewsletter(a.T, tok1)]);
    assert.equal([c1, c2].filter((r) => r.ok).length, 1, "single-use token confirmed twice");
    assert.deepEqual(await nl.confirmNewsletter(a.T, tok1), { ok: false, reason: "invalid" });
    const row = await withTenantContext(a.T, (tx) => tx.newsletterSubscriber.findUniqueOrThrow({ where: { tenantId_email: { tenantId: a.T, email: mail } } }));
    assert.equal(row.status, "confirmed");
    assert.equal(row.confirmTokenHash, null);
    assert.equal((await nl.subscribeToNewsletter(ctx(a))).mailed, false, "confirmed address is not re-mailed");
    // unsubscribe token: B's row id signed for B cannot unsubscribe A's row; A's token on B fails
    const rowB = await withTenantContext(b.T, (tx) => tx.newsletterSubscriber.findUniqueOrThrow({ where: { tenantId_email: { tenantId: b.T, email: mail } } }));
    const tA = nl.signUnsubscribeToken(a.T, row.id);
    assert.deepEqual(await nl.unsubscribeNewsletter(b.T, tA), { ok: false });
    assert.deepEqual(await nl.unsubscribeNewsletter(a.T, nl.signUnsubscribeToken(b.T, rowB.id)), { ok: false });
    assert.deepEqual(await nl.unsubscribeNewsletter(a.T, tA + "0"), { ok: false });
    assert.deepEqual(await nl.unsubscribeNewsletter(a.T, tA), { ok: true });
    assert.deepEqual(await nl.unsubscribeNewsletter(a.T, tA), { ok: true }, "replay is idempotent");
    const stB = await withTenantContext(b.T, (tx) => tx.newsletterSubscriber.findUniqueOrThrow({ where: { id: rowB.id }, select: { status: true } }));
    assert.equal(stB.status, "pending", "tenant B row untouched");
    // resubscribe after unsubscribe goes back to pending with a NEW token; stale token is dead
    assert.equal((await nl.subscribeToNewsletter(ctx(a))).mailed, true);
    const tok2 = rawFrom(emails[emails.length - 1].html);
    assert.notEqual(tok1, tok2);
    assert.deepEqual(await nl.confirmNewsletter(a.T, tok1), { ok: false, reason: "invalid" });
    // expired token
    await withTenantContext(a.T, (tx) => tx.newsletterSubscriber.update({ where: { id: row.id }, data: { confirmExpiresAt: new Date(Date.now() - 1000) } }));
    assert.deepEqual(await nl.confirmNewsletter(a.T, tok2), { ok: false, reason: "expired" });
    // unsubscribe while pending kills the pending token (no confirm after unsubscribe)
    await withTenantContext(a.T, (tx) => tx.newsletterSubscriber.update({ where: { id: row.id }, data: { confirmExpiresAt: new Date(Date.now() + 99999) } }));
    assert.deepEqual(await nl.unsubscribeNewsletter(a.T, tA), { ok: true });
    assert.deepEqual(await nl.confirmNewsletter(a.T, tok2), { ok: false, reason: "invalid" });
    assert.ok(createHash); // keep import used
  });
} finally {
  for (const fx of [a, b]) await withTenantContext(fx.T, async (tx) => { await tx.moderationItem.deleteMany({}); await tx.tenantDocument.deleteMany({}); await tx.productImportRow.deleteMany({}); await tx.productImportJob.deleteMany({}); await tx.caseStudy.deleteMany({}); await tx.customerAddress.deleteMany({}); await tx.newsletterSubscriber.deleteMany({}); }).catch((e) => console.error("pre-purge", String(e).slice(0, 150)));
  await H.purgeAll(a.T).catch((e) => console.error("purge a", e));
  await H.purgeAll(b.T).catch((e) => console.error("purge b", e));
  const left = await prisma.tenant.count({ where: { id: { in: [a.T, b.T] } } });
  console.log("tenants left:", left);
  await prisma.$disconnect();
}
console.log(failures === 0 ? "all passed" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
