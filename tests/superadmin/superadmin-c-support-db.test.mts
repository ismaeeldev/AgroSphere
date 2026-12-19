// Super Admin audit C - support against the real DB (throwaway tenant + throwaway platform_staff user, both purged):
// internal notes never reach the tenant, staff thread shows them, SLA-breach alert fires once per deadline and re-arms on reopen,
// priority by plan, assignment guard, closed-ticket rules, hostile text stored inert, pagination ties.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-c-support-db.test.mts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { withPlatformContext } from "../../lib/auth-db";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { addTenantReply, createTenantTicket, getTenantTicket } from "../../lib/support/tenant-service";
import { addInternalNote, addStaffReply, assignTicket, getStaffTicket, listStaffTickets, staffTransition } from "../../lib/support/staff-service";
import { runSlaBreachAlerts } from "../../lib/support/sla-alerts";

const SUB = `sacsup${Date.now().toString(36)}`;
let tenantId = "";
const staffId = randomUUID();
const ownerId = randomUUID();
let passed = 0;
const ok = (m: string) => { passed++; console.log(`ok - ${m}`); };
const mails: { to: string; subject: string; html: string }[] = [];
const mail = async (m: { to: string; subject: string; html: string }) => { mails.push(m); };

async function main() {
  tenantId = await createTenant(SUB, "business", "SA-C support tenant");
  await withPlatformContext((tx) => tx.user.create({ data: { id: staffId, tenantId: null, roles: ["platform_staff"], name: "SA-C Staff", email: `${staffId}@sac.example.test` } }));
  const actor = { id: staffId, name: "SA-C Staff" };
  const tenantActor = { id: ownerId, name: "Owner", email: `${ownerId}@sac.example.test` };
  const XSS = "<script>alert(1)</script> OR 1=1 -- {{7*7}} ‮rtl \u{1F331}";

  const created = await createTenantTicket(tenantId, tenantActor, { type: "platform_issue", subject: "SA-C sla ticket", body: XSS + " padding" }, { mail });
  assert.equal(created.kind, "created");
  const id = (created as unknown as { ticket: { id: string } }).ticket.id;
  const detail0 = await getStaffTicket(id);
  assert.equal(detail0?.priority, "priority", "business plan => priority");
  assert.equal(detail0?.body.includes("<script>"), true, "hostile text stored inert, rendered as text by the UI");
  ok("ticket created; business plan -> priority; hostile text stored verbatim (UI renders text nodes)");

  assert.equal((await assignTicket(actor, id, "not-a-staff-id")).kind, "not_staff");
  assert.equal((await assignTicket(actor, id, ownerId)).kind, "not_staff");
  assert.equal((await assignTicket(actor, id, staffId)).kind, "ok");
  ok("assignment only to platform staff");

  assert.equal((await addStaffReply(actor, id, "Public reply", { mail })).kind, "ok");
  const afterReply0 = await withPlatformContext((tx) => tx.supportTicket.findUnique({ where: { id }, select: { status: true, firstResponseAt: true } }));
  assert.equal(afterReply0?.status, "in_progress", "first staff reply moves open -> in_progress");
  assert.ok(afterReply0?.firstResponseAt, "first response stamped");
  assert.equal((await addInternalNote(actor, id, "SECRET internal note about the tenant")).kind, "ok");
  const staffView = await getStaffTicket(id);
  assert.equal(staffView?.replies.filter((r) => r.internal).length, 1);
  assert.equal(staffView?.replies.find((r) => r.internal)?.body, "SECRET internal note about the tenant");
  const tenantView = await getTenantTicket(tenantId, id);
  assert.ok(tenantView);
  assert.equal(tenantView.replies.length, 1, "tenant sees only the public reply");
  assert.ok(!JSON.stringify(tenantView).includes("SECRET"), "internal note never leaks to the tenant");
  assert.ok(!mails.some((m) => m.html.includes("SECRET")), "internal note is never emailed");
  assert.equal((await addInternalNote(actor, "nope", "x")).kind, "not_found");
  ok("internal notes: visible to staff, absent from the tenant payload and from every email");

  await withPlatformContext((tx) => tx.supportTicket.update({ where: { id }, data: { slaBreachAt: new Date(Date.now() - 3_600_000), firstResponseAt: null } }));
  await addInternalNote(actor, id, "note must not stop the clock");
  assert.equal((await withPlatformContext((tx) => tx.supportTicket.findUnique({ where: { id }, select: { firstResponseAt: true } })))?.firstResponseAt, null, "internal note does not stop the SLA clock");
  const breachedList = await listStaffTickets({ breached: true, tenantId }, null, 25);
  assert.equal(breachedList.rows.length, 1);
  assert.equal(breachedList.rows[0].sla, "breached");
  mails.length = 0;
  const r1 = await runSlaBreachAlerts({ mail, onlyIds: [id] });
  assert.deepEqual(r1, { breached: 1, alerted: true });
  assert.equal(mails.length, 1);
  assert.ok(mails[0].html.includes("SA-C sla ticket"));
  const r2 = await runSlaBreachAlerts({ mail, onlyIds: [id] });
  assert.deepEqual(r2, { breached: 0, alerted: false });
  ok("SLA breach alert: one digest per deadline, silent on the next run");

  assert.equal((await addStaffReply(actor, id, "second public reply", { mail })).kind, "ok");
  assert.equal((await listStaffTickets({ breached: true, tenantId }, null, 25)).rows.length, 0, "first response stops the SLA clock");
  assert.equal((await staffTransition(actor, id, "resolved", { mail })).kind, "ok");
  assert.equal((await staffTransition(actor, id, "reopened", { mail })).kind, "ok");
  const after = await withPlatformContext((tx) => tx.supportTicket.findUnique({ where: { id }, select: { slaAlertedAt: true, slaBreachAt: true, status: true } }));
  assert.equal(after?.status, "reopened");
  assert.equal(after?.slaAlertedAt, null);
  assert.ok(after!.slaBreachAt!.getTime() > Date.now());
  assert.equal((await staffTransition(actor, id, "closed", { mail })).kind, "illegal");
  ok("reopen sets a fresh deadline and re-arms the alert; illegal transition refused");

  assert.equal((await staffTransition(actor, id, "in_progress")).kind, "ok");
  assert.equal((await staffTransition(actor, id, "resolved")).kind, "ok");
  const rep = await addTenantReply(tenantId, tenantActor, id, "Still broken", { mail });
  assert.equal(rep.kind, "ok");
  assert.equal((await getStaffTicket(id))?.status, "reopened");
  assert.equal((await staffTransition(actor, id, "in_progress")).kind, "ok");
  assert.equal((await staffTransition(actor, id, "resolved")).kind, "ok");
  assert.equal((await staffTransition(actor, id, "closed")).kind, "ok");
  assert.equal((await addStaffReply(actor, id, "after close")).kind, "closed");
  assert.equal((await addInternalNote(actor, id, "post-mortem note")).kind, "ok", "internal notes are allowed on closed tickets");
  assert.equal((await assignTicket(actor, id, null)).kind, "closed");
  ok("tenant reply reopens a resolved ticket; closed ticket refuses replies/assignment but keeps internal notes");

  const ts = new Date(Date.now() - 86_400_000);
  const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await withPlatformContext(async (tx) => {
    for (const t of ids) await tx.supportTicket.create({ data: { id: t, tenantId, type: "billing", priority: "normal", status: "open", submittedBy: "x@y.test", subject: "tie", body: "tie ticket body", createdAt: ts } });
  });
  const seen: string[] = [];
  let cursor: { createdAt: string; id: string } | null = null;
  for (let i = 0; i < 10; i++) {
    const page: Awaited<ReturnType<typeof listStaffTickets>> = await listStaffTickets({ tenantId }, cursor, 2);
    seen.push(...page.rows.map((r) => r.id));
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  assert.equal(new Set(seen).size, seen.length, "no duplicates across pages");
  assert.equal(seen.length, 6, "all 6 tickets of the tenant seen exactly once (5 tied + 1)");
  ok("pagination with identical createdAt: stable, no duplicate or skipped rows");
}

main().then(() => console.log(`\n${passed} checks passed`)).catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    // Owner connection (app_user cannot delete TicketReply): one transaction, hard statement timeout, always closed.
    let leftRows = -1;
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
    const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, connectionTimeoutMillis: 20_000 });
    try {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        await c.query("SET LOCAL statement_timeout = '15000'");
        await c.query(`DELETE FROM "TicketReply" WHERE "ticketId" IN (SELECT id FROM "SupportTicket" WHERE "tenantId" = $1)`, [tenantId || "none"]);
        await c.query(`DELETE FROM "SupportTicket" WHERE "tenantId" = $1`, [tenantId || "none"]);
        await c.query(`DELETE FROM "User" WHERE id = $1`, [staffId]);
        await c.query("COMMIT");
        const q = await c.query(`SELECT (SELECT count(*) FROM "SupportTicket" WHERE "tenantId" = $1)::int AS t, (SELECT count(*) FROM "User" WHERE id = $2)::int AS u`, [tenantId || "none", staffId]);
        leftRows = q.rows[0].t + q.rows[0].u;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    } catch (e) { console.error("CLEANUP FAILED", e); process.exitCode = 1; }
    finally { await pool.end().catch(() => undefined); }
    console.log(`cleanup check: ticket+user rows left ${leftRows}`);
    if (leftRows !== 0) process.exitCode = 1;
    if (tenantId) await purgeTenant(tenantId).catch((e) => console.error("PURGE FAILED", e));
    const left = await prisma.tenant.count({ where: { subdomain: SUB } });
    console.log(`purge check: tenants left ${left}`);
    if (left) process.exitCode = 1;
    await prisma.$disconnect();
  });
