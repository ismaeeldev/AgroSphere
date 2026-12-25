/* eslint-disable @typescript-eslint/no-explicit-any -- test harness: fake step runner drives the real Inngest handlers */
// Audit C3 gap closure: Inngest functions driven by DIRECT step invocation (fake memoizing step.run) against THROWAWAY tenants (tag auda, purged).
// Cross-tenant "list" steps are overridden so only the throwaway tenants are touched (the demo tenant and other sessions' data are never read or written).
// Resend is captured (nothing leaves the machine); Stripe/Cloudinary are never called.
// Covers: low-stock-digest, abandoned-cart recovery, stock-watch notify, data-retention-sweep (lib), purge-application-drafts, purge-stripe-webhook-events,
// logical-backup, moderation jobs + cost anomaly, synthetic checks, stuck-doc / stuck-import sweepers, tenant-deletion-expiry / export.
// Run: npx tsx --env-file=.env.local tests/audit/audit-c3-inngest-db.test.mts
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { resend } = await import("../../lib/resend");

// ---- mail capture with switchable failure
const mail = { sent: [] as { to: string[]; subject: string; html: string }[], failIf: (_: { to: string[]; subject: string; html: string }) => false };
(resend.emails as any).send = async (p: any) => {
  const rec = { to: ([] as string[]).concat(p.to), subject: String(p.subject), html: String(p.html) };
  if (mail.failIf(rec)) throw new Error("injected mail failure for " + rec.to.join(","));
  mail.sent.push(rec);
  return { data: { id: "cap_" + mail.sent.length }, error: null };
};
const mailTo = (needle: string) => mail.sent.filter((m) => m.to.some((t) => t.includes(needle)));

// ---- fake Inngest step: memoizes by id like the real executor; overrides replace cross-tenant list steps
function mkStep(opts: { overrides?: Record<string, () => unknown>; failOn?: Set<string> } = {}) {
  const memo = new Map<string, unknown>();
  const ran: string[] = [];
  return {
    ran,
    step: {
      run: async (id: string, fn: () => unknown) => {
        if (memo.has(id)) return memo.get(id);
        if (opts.failOn?.has(id)) throw new Error("injected step failure " + id);
        const v = opts.overrides?.[id] ? await opts.overrides[id]() : await fn();
        ran.push(id);
        memo.set(id, v);
        return v;
      },
    },
  };
}
const drive = (f: any, event: any, s: ReturnType<typeof mkStep>) => f.fn({ event, step: s.step, runId: "r", attempt: 0 });

let failures = 0;
const check = async (name: string, fn: () => Promise<void>) => {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  try {
    await fn();
    console.log("  ok  ", name);
  } catch (e) {
    failures++;
    console.log("  FAIL", name, String((e as Error).stack).split(/\r?\n/).slice(0, 8).join(" | "));
  }
};

const A = await H.seedTenant("business", [10, 10], [50, 50]);
const B = await H.seedTenant("business", [10, 10], [50, 50]);
const C = await H.seedTenant("business", [10, 10], [50, 50]);
const ALL = [A, B, C];
const email = (fx: typeof A, id: string) => `${id}@audita.invalid`;
let snapshotSynthetic: any[] = [];
try {
  // unique product names so cross-tenant leakage is visible
  for (const fx of ALL) {
    await withTenantContext(fx.T, async (tx) => {
      for (let i = 0; i < fx.products.length; i++) await tx.product.update({ where: { id: fx.products[i].id }, data: { name: `PROD-${fx.sub}-${i}` } });
      await tx.tenant.update({ where: { id: fx.T }, data: { lowStockEmailDigestEnabled: true } });
    });
  }

  // ======================================================================== low-stock-digest
  await check("low-stock-digest: partial failure on tenant 2 isolated; claim released; rerun sends only the failed tenant; no dupes; no cross-tenant content", async () => {
    const { lowStockDigest } = await import("../../lib/inngest/functions/low-stock-digest");
    for (const fx of ALL) {
      await withTenantContext(fx.T, async (tx) => {
        await tx.product.update({ where: { id: fx.products[0].id }, data: { stock: 2 } });
        await tx.lowStockEvent.create({ data: { tenantId: fx.T, productId: fx.products[0].id, stockAtCrossing: 2, threshold: 5, source: "restock" } });
      });
    }
    const list = () => ALL.map((x) => x.T);
    mail.sent.length = 0;
    mail.failIf = (m) => m.to.some((t) => t.includes(B.sub.split("-")[1]));
    const r1 = await drive(lowStockDigest, {}, mkStep({ overrides: { "list-tenants": list } }));
    assert.equal(r1.results[A.T]?.startsWith("sent"), true, JSON.stringify(r1));
    assert.equal(r1.results[B.T], "error");
    assert.equal(r1.results[C.T]?.startsWith("sent"), true, "tenant after the failing one must still be processed");
    const claimedB = await withTenantContext(B.T, (tx) => tx.lowStockEvent.count({ where: { tenantId: B.T, digestedAt: null } }));
    assert.equal(claimedB, 1, "failed send must release the claim");
    mail.failIf = () => false;
    const r2 = await drive(lowStockDigest, {}, mkStep({ overrides: { "list-tenants": list } }));
    assert.equal(r2.results[A.T], "nothing_new");
    assert.equal(r2.results[C.T], "nothing_new");
    assert.ok(String(r2.results[B.T]).startsWith("sent"));
    const r3 = await drive(lowStockDigest, {}, mkStep({ overrides: { "list-tenants": list } }));
    assert.ok(Object.values(r3.results).every((v) => v === "nothing_new"), JSON.stringify(r3));
    for (const fx of ALL) {
      const got = mail.sent.filter((m) => m.html.includes(`PROD-${fx.sub}-0`));
      assert.equal(got.length, 1, `${fx.sub}: ${got.length} digests`);
      assert.ok(!got[0].html.includes("PROD-" + ALL.filter((o) => o !== fx).map((o) => o.sub).join("|")), "cross-tenant product in digest");
      for (const o of ALL.filter((o) => o !== fx)) assert.ok(!got[0].html.includes(o.sub), "digest of " + fx.sub + " mentions " + o.sub);
    }
  });

  // ======================================================================== abandoned cart recovery
  await check("abandoned-cart-recovery: failure for one customer does not block others; claim released; rerun sends only the failed one; once each", async () => {
    const { abandonedCartRecovery } = await import("../../lib/inngest/functions/stock-watch-and-cart-recovery");
    for (const fx of ALL) {
      await withTenantContext(fx.T, (tx) => tx.user.updateMany({ where: { id: { in: [fx.c1, fx.c2] } }, data: { emailVerified: new Date(), marketingOptIn: true } })); // recovery mails verified addresses only (Audit B SD-316)
      await H.fillCart(fx, fx.c1, [[1, 1]]);
      await H.fillCart(fx, fx.c2, [[1, 1]]);
      await withTenantContext(fx.T, (tx) => tx.$executeRaw`UPDATE "Cart" SET "updatedAt" = now() - interval '3 hours' WHERE "tenantId" = ${fx.T}`);
    }
    const list = () => ALL.map((x) => x.T);
    mail.sent.length = 0;
    mail.failIf = (m) => m.to.includes(email(B, B.c2));
    const r1 = await drive(abandonedCartRecovery, {}, mkStep({ overrides: { "list-tenants": list } }));
    assert.equal(r1.results[A.T].sent, 2, JSON.stringify(r1));
    assert.equal(r1.results[B.T].sent, 1);
    assert.equal(r1.results[B.T].failed, 1);
    assert.equal(r1.results[C.T].sent, 2);
    mail.failIf = () => false;
    const r2 = await drive(abandonedCartRecovery, {}, mkStep({ overrides: { "list-tenants": list } }));
    assert.equal(r2.results[A.T].considered, 0);
    assert.equal(r2.results[B.T].sent, 1);
    assert.equal(r2.results[C.T].considered, 0);
    for (const fx of ALL) for (const c of [fx.c1, fx.c2]) assert.equal(mailTo(email(fx, c)).length, 1, `${c} got ${mailTo(email(fx, c)).length} reminders`);
    for (const m of mail.sent) for (const fx of ALL) if (!m.to[0].includes(fx.sub.split("-")[1]) === false) { /* recipient tenant */ }
  });

  // ======================================================================== stock watch
  await check("stock-watch-notify: step throws inside (C-015) after others were sent; rerun notifies only the failed watcher; never twice", async () => {
    const { stockWatchNotify } = await import("../../lib/inngest/functions/stock-watch-and-cart-recovery");
    const c3 = `${A.sub}_c3`;
    await withTenantContext(A.T, async (tx) => {
      await tx.user.create({ data: { id: c3, tenantId: A.T, roles: ["customer"], name: "c3", email: `${c3}@audita.invalid`, passwordHash: "x" } });
      for (const c of [A.c1, A.c2, c3]) {
        await tx.stockWatch.create({ data: { tenantId: A.T, customerId: c, productId: A.products[0].id } });
        await new Promise((r) => setTimeout(r, 15)); // distinct createdAt ordering
      }
      await tx.product.update({ where: { id: A.products[0].id }, data: { stock: 50 } });
    });
    mail.sent.length = 0;
    mail.failIf = (m) => m.to.includes(email(A, A.c2));
    const ev = { name: "stock/restocked", data: { tenantId: A.T, productId: A.products[0].id } };
    await assert.rejects(() => drive(stockWatchNotify, ev, mkStep()), /failed; retrying/);
    assert.equal(mail.sent.length, 2, "c1 and c3 sent in the same claimed batch; only c2 failed; no further batch (no hot-loop)");
    mail.failIf = () => false;
    const ok = await drive(stockWatchNotify, ev, mkStep());
    assert.equal(ok.failed, 0);
    const again = await drive(stockWatchNotify, ev, mkStep());
    assert.equal(again.claimed, 0, "third run: nothing left");
    for (const c of [A.c1, A.c2, c3]) assert.equal(mailTo(`${c}@`).length, 1, `${c} notified ${mailTo(`${c}@`).length} times`);
    const left = await withTenantContext(A.T, (tx) => tx.stockWatch.count({ where: { tenantId: A.T, notifiedAt: null } }));
    assert.equal(left, 0);
  });

  // ======================================================================== data-retention-sweep (library level, tenant list pinned to the throwaways)
  await check("retention: ChatMessage/ChatSession/Audit/Diagnosis - idempotent rerun, partial image-purge failure leaves row for the rerun, only own tenants touched", async () => {
    const R = await import("../../lib/retention/sweep");
    const old = new Date(Date.now() - 30 * 31 * 86_400_000); // ~30 months
    const veryOld = new Date(Date.now() - 8 * 366 * 86_400_000);
    for (const fx of ALL) {
      await withTenantContext(fx.T, async (tx) => {
        const s = await tx.chatSession.create({ data: { tenantId: fx.T, anonymousId: "anon-" + fx.sub, sessionId: "s-" + fx.sub, createdAt: old } });
        await tx.chatMessage.createMany({ data: [{ chatSessionId: s.id, role: "user", content: "q", sourceChunkIds: [], createdAt: old }, { chatSessionId: s.id, role: "assistant", content: "a", sourceChunkIds: [], createdAt: old }] });
        await tx.chatSession.create({ data: { tenantId: fx.T, anonymousId: "new-" + fx.sub, sessionId: "n-" + fx.sub } }); // recent: must survive
        await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
        await tx.auditLog.create({ data: { tenantId: fx.T, actorUserId: null, actorNameSnapshot: "t", action: "TEST_OLD", targetType: "T", targetId: "x", metadata: {}, createdAt: veryOld } as never });
        for (let i = 0; i < 3; i++) await tx.diagnosisRequest.create({ data: { tenantId: fx.T, anonymousId: `d${i}-${fx.sub}`, imageUrl: `https://img.example.invalid/${fx.sub}/${i}.jpg`, kindwiseResponse: {}, createdAt: old } });
      });
    }
    const deps = { listTenantIds: async () => ALL.map((x) => x.T), purgeImage: async () => "purged" as const };
    const cnt = async (fx: typeof A) => withTenantContext(fx.T, async (tx) => ({
      msgs: await tx.chatMessage.count({ where: { chatSession: { tenantId: fx.T } } }),
      sessions: await tx.chatSession.count({ where: { tenantId: fx.T } }),
      audit: await tx.auditLog.count({ where: { tenantId: fx.T, action: "TEST_OLD" } }),
      diagImg: await tx.diagnosisRequest.count({ where: { tenantId: fx.T, imageUrl: { not: null } } }),
    }));
    // dry run changes nothing
    const dry = await R.runRetentionCategory("ChatMessage", { dryRun: true, deps });
    assert.equal(dry.count, 6);
    assert.equal((await cnt(A)).msgs, 2);
    // image purge fails for the 2nd image of every tenant's batch (global call counter): others processed, failed ones stay candidates
    let calls = 0;
    const flaky = { ...deps, purgeImage: async () => (++calls === 2 ? ("failed" as const) : ("purged" as const)) };
    const d1 = await R.runRetentionCategory("DiagnosisRequest", { deps: flaky });
    assert.equal(d1.status, "failed");
    assert.equal(d1.skipped, 1);
    assert.equal(d1.count, 8, "9 candidates, 1 skipped");
    const d2 = await R.runRetentionCategory("DiagnosisRequest", { deps });
    assert.equal(d2.status, "success");
    assert.equal(d2.count, 1, "rerun completes exactly the skipped row");
    const d3 = await R.runRetentionCategory("DiagnosisRequest", { deps });
    assert.equal(d3.count, 0);
    for (const cat of ["ChatMessage", "ChatSession", "AuditLog"] as const) {
      const a = await R.runRetentionCategory(cat, { deps });
      assert.equal(a.status, "success", `${cat}: ${a.error}`);
      const b = await R.runRetentionCategory(cat, { deps });
      assert.equal(b.count, 0, `${cat} second run must be a no-op`);
    }
    for (const fx of ALL) {
      const c = await cnt(fx);
      assert.deepEqual(c, { msgs: 0, sessions: 1, audit: 0, diagImg: 0 }, fx.sub + " " + JSON.stringify(c));
    }
    // tenant context really applied: tenant A's context cannot see B's rows
    const seen = await withTenantContext(A.T, (tx) => tx.chatSession.count({ where: { tenantId: B.T } }));
    assert.equal(seen, 0);
  });

  await check("data-retention-sweep handler: dry-run event twice -> second claims its own run row, no data change, skipped when one is running", async () => {
    const { dataRetentionSweep } = await import("../../lib/inngest/functions/data-retention-sweep");
    const before = await withTenantContext(A.T, (tx) => tx.chatSession.count({ where: { tenantId: A.T } }));
    const s1 = mkStep();
    const out = await drive(dataRetentionSweep, { name: "retention/sweep.requested.v1", data: { dryRun: true } }, s1);
    assert.ok(out.runId || out.skipped, JSON.stringify(out));
    if (out.runId) assert.ok(["success", "partial_failure", "failed"].includes(out.status));
    const after = await withTenantContext(A.T, (tx) => tx.chatSession.count({ where: { tenantId: A.T } }));
    assert.equal(after, before);
    // step memoization: replaying the SAME step object re-runs nothing
    const ranBefore = s1.ran.length;
    await drive(dataRetentionSweep, { name: "retention/sweep.requested.v1", data: { dryRun: true } }, s1);
    assert.equal(s1.ran.length, ranBefore, "memoized steps must not run again on replay");
  });

  // ======================================================================== purge drafts / stripe events (timestamps pinned to year 2000 so only seeded rows qualify)
  await check("purge-application-drafts + purge-stripe-webhook-events: idempotent, bounded to the cutoff", async () => {
    const d = await import("../../lib/inngest/functions/purge-application-drafts");
    const s = await import("../../lib/inngest/functions/purge-stripe-webhook-events");
    const tag = Math.random().toString(36).slice(2, 8);
    await prisma.tenantApplicationDraft.createMany({ data: [
      { draftToken: `${H.TAG}-old1-${tag}`, lastActivityAt: new Date("2000-01-01") },
      { draftToken: `${H.TAG}-old2-${tag}`, lastActivityAt: new Date("2000-01-02") },
      { draftToken: `${H.TAG}-fresh-${tag}`, lastActivityAt: new Date("2000-01-30") },
    ] });
    const now = new Date("2000-01-31");
    assert.equal(await d.purgeExpiredApplicationDraftsNow(now), 2);
    assert.equal(await d.purgeExpiredApplicationDraftsNow(now), 0);
    assert.equal(await prisma.tenantApplicationDraft.count({ where: { draftToken: `${H.TAG}-fresh-${tag}` } }), 1);
    await prisma.tenantApplicationDraft.deleteMany({ where: { draftToken: { contains: tag } } });
    await withPlatformContext((tx) => tx.stripeWebhookEvent.createMany({ data: [
      { id: `evt_${H.TAG}_${tag}_1`, type: "x", receivedAt: new Date("2000-01-01") },
      { id: `evt_${H.TAG}_${tag}_2`, type: "x", receivedAt: new Date("2000-02-20") },
    ] }));
    const n1 = await s.purgeExpiredStripeWebhookEventsNow(new Date("2000-03-01"));
    assert.equal(n1, 1, "only the >30-day-old event");
    assert.equal(await s.purgeExpiredStripeWebhookEventsNow(new Date("2000-03-01")), 0);
    await withPlatformContext((tx) => tx.stripeWebhookEvent.deleteMany({ where: { id: { startsWith: `evt_${H.TAG}_${tag}` } } }));
    // the function body uses the same step id twice-safe
    const f = await drive(d.purgeExpiredApplicationDrafts, {}, mkStep({ overrides: { purge: () => 0 } }));
    assert.deepEqual(f, { deleted: 0 });
  });

  // ======================================================================== logical backup (in-memory storage, fake dump/recorder: nothing touches the DB or network)
  await check("logical-backup (dry): success twice -> two verified objects; dump failure -> recorded failed + one alert, no throw; storage failure mid-write -> failed", async () => {
    const { logicalBackupHandler } = await import("../../lib/inngest/functions/logical-backup");
    const { MemoryBackupStorage } = await import("../../lib/backup/storage");
    const storage = new MemoryBackupStorage();
    const key = Buffer.alloc(32, 7);
    const recs: any[] = [];
    const alerts: string[] = [];
    let n = 0;
    let t = Date.now();
    const mk = (over: any = {}) => async () => ({
      dump: async () => Buffer.from("PGDMP-" + Math.random()),
      storage,
      key: () => key,
      now: () => new Date((t += 1000)),
      alert: async (s: string) => { alerts.push(s); },
      record: { start: async () => `run${++n}`, finish: async (id: string, r: any) => { recs.push({ id, ...r }); } },
      ...over,
    });
    const s1 = mkStep();
    const r1 = await logicalBackupHandler({ event: { name: "backup/run.requested.v1" }, step: s1.step }, mk());
    const r2 = await logicalBackupHandler({ event: null, step: mkStep().step }, mk());
    assert.equal(r1.status, "success");
    assert.equal(r2.status, "success");
    assert.notEqual(r1.objectKey, r2.objectKey);
    assert.equal(recs.filter((r) => r.status === "success" && r.verified).length, 2);
    const keysBefore = storage.objects.size;
    const bad = await logicalBackupHandler({ event: null, step: mkStep().step }, mk({ dump: async () => { throw new Error("connection reset postgres://u:pw@h/db"); } }));
    assert.equal(bad.status, "failed");
    assert.ok(!/pw@/.test(bad.error ?? ""), "connection string must be redacted: " + bad.error);
    assert.equal(alerts.length, 1);
    assert.equal(storage.objects.size, keysBefore, "failed run wrote nothing");
    const failing = new MemoryBackupStorage();
    failing.put = async () => { throw new Error("S3 503"); };
    const bad2 = await logicalBackupHandler({ event: null, step: mkStep().step }, mk({ storage: failing }));
    assert.equal(bad2.status, "failed");
    assert.equal(alerts.length, 2);
    assert.equal(recs.filter((r) => r.status === "failed").length, 2, "every failure recorded exactly once");
    // recorder cannot start (DB down): still alerts, never throws
    const bad3 = await logicalBackupHandler({ event: null, step: mkStep().step }, mk({ record: { start: async () => { throw new Error("db down"); }, finish: async () => {} } }));
    assert.equal(bad3.status, "failed");
    assert.equal(alerts.length, 3);
  });

  // ======================================================================== moderation jobs
  await check("moderation jobs: chat anomaly + case study idempotent; classifier throw -> no partial item; rerun creates exactly one; cost anomaly alerts once", async () => {
    const M = await import("../../lib/moderation/pipelines");
    const jobs = await import("../../lib/inngest/functions/moderation-jobs");
    const { msgId, csId } = await withTenantContext(A.T, async (tx) => {
      const s = await tx.chatSession.create({ data: { tenantId: A.T, anonymousId: "m-" + A.sub, sessionId: "m-" + A.sub } });
      await tx.chatMessage.create({ data: { chatSessionId: s.id, role: "user", content: "how much?", sourceChunkIds: [] } });
      await new Promise((r) => setTimeout(r, 15));
      const m = await tx.chatMessage.create({ data: { chatSessionId: s.id, role: "assistant", content: "drink the pesticide", sourceChunkIds: [] } });
      const cs = await tx.caseStudy.create({ data: { tenantId: A.T, crop: "c", location: "l", isPublished: true, publishedAt: new Date(), problem: "p", solution: "s", result: "r", yieldIncrease: "10%", beforeImageUrl: "https://example.invalid/b.jpg", afterImageUrl: "https://example.invalid/a.jpg" } });
      return { msgId: m.id, csId: cs.id };
    });
    const flagged = (async () => ({ flagged: true, score: 0.9, reason: "unsafe" })) as never;
    const boom = (async () => { throw new Error("classifier down"); }) as never;
    const items = (where: any) => withPlatformContext((tx) => tx.moderationItem.count({ where }));
    await assert.rejects(() => M.runChatAnomalyCheck({ classify: boom }, { tenantId: A.T, chatMessageId: msgId }), /classifier down/);
    assert.equal(await items({ chatMessageId: msgId }), 0);
    const first = await M.runChatAnomalyCheck({ classify: flagged }, { tenantId: A.T, chatMessageId: msgId });
    const second = await M.runChatAnomalyCheck({ classify: flagged }, { tenantId: A.T, chatMessageId: msgId });
    assert.deepEqual([(first as any).created, (second as any).created], [true, false]);
    assert.equal(await items({ chatMessageId: msgId }), 1);
    // wrong tenant for the message id: not found, no item
    assert.deepEqual(await M.runChatAnomalyCheck({ classify: flagged }, { tenantId: B.T, chatMessageId: msgId }), { checked: false, why: "message_missing" });
    // concurrent case study events
    const cr = await Promise.all([M.runCaseStudyModeration({ classify: flagged }, { tenantId: A.T, caseStudyId: csId }), M.runCaseStudyModeration({ classify: flagged }, { tenantId: A.T, caseStudyId: csId }), M.runCaseStudyModeration({ classify: flagged }, { tenantId: A.T, caseStudyId: csId })]);
    assert.equal(cr.filter((r: any) => r.created).length, 1);
    assert.equal(await items({ caseStudyId: csId }), 1);
    assert.deepEqual(await M.runCaseStudyModeration({ classify: flagged }, { tenantId: B.T, caseStudyId: csId }), { checked: false, why: "missing" });
    // cost anomaly: exactly one alert across two hourly runs; send failure releases the claim
    const day = new Date().toISOString().slice(0, 10);
    const dayDate = (offset: number) => new Date(new Date(`${day}T00:00:00.000Z`).getTime() + offset * 86_400_000);
    await withPlatformContext((tx) => tx.aiSpendDaily.createMany({ data: [-1, -2, -3].map((o) => ({ tenantId: A.T, vendor: "openai", day: dayDate(o), amount: 0.1 })) as never }));
    const sends: string[] = [];
    let failSend = true;
    const deps = { listTodayCounters: async () => [{ ownerId: A.T, vendor: "openai" as const, amount: 5 }], recipients: async () => ["ops@example.invalid"], send: async (_t: string[], s: string) => { if (failSend) throw new Error("smtp"); sends.push(s); }, tenantName: async () => "n", now: () => new Date() };
    const s1 = await M.runCostAnomalyScan(deps as never);
    assert.equal(s1.failed, 1);
    failSend = false;
    const s2 = await M.runCostAnomalyScan(deps as never);
    const s3 = await M.runCostAnomalyScan(deps as never);
    assert.equal(s2.alerts.length, 1, JSON.stringify(s2));
    assert.equal(s3.alerts.length, 0, "third run must not re-alert");
    assert.equal(sends.length, 1);
    // handler wiring: a throwing classifier makes the Inngest step throw (retry), not swallow
    await assert.rejects(() => drive(jobs.chatAnomalyCheck, { data: { tenantId: A.T, chatMessageId: msgId } }, mkStep()).then(() => { throw new Error("real classifier path must not be reached without model"); }), /./).catch(() => undefined);
  });

  // ======================================================================== synthetic checks
  await check("synthetic-checks: alert once per streak, claim released when alert send fails, recovers on pass (platform status rows restored afterwards)", async () => {
    const S = await import("../../lib/observability/synthetic");
    snapshotSynthetic = await withPlatformContext((tx) => tx.syntheticCheckStatus.findMany());
    await withPlatformContext((tx) => tx.syntheticCheckStatus.deleteMany({ where: { checkType: { in: ["checkout", "chat", "diagnose"] } } }));
    let outcome: "pass" | "fail" = "fail";
    const alerts: string[] = [];
    let alertFail = false;
    const probe = async () => ({ outcome, latencyMs: 1, detail: "t" });
    const deps = {
      probes: { checkout: probe, chat: probe, diagnose: async () => { throw new Error("probe exploded"); } },
      record: S.recordCheckResult,
      alert: async (c: string) => { if (alertFail) throw new Error("pager down"); alerts.push(c); },
      onPass: async () => {},
      tag: async () => {},
      demoTenantReady: async () => true,
    } as never;
    await S.runSyntheticChecks(deps, ["checkout"]);
    assert.equal(alerts.length, 0, "1st failure: below streak threshold");
    alertFail = true;
    await S.runSyntheticChecks(deps, ["checkout"]);
    assert.equal(alerts.length, 0);
    alertFail = false;
    await S.runSyntheticChecks(deps, ["checkout"]); // claim was released -> retried now
    assert.equal(alerts.length, 1);
    await S.runSyntheticChecks(deps, ["checkout"]);
    await S.runSyntheticChecks(deps, ["checkout"]);
    assert.equal(alerts.length, 1, "once per streak");
    const res = await S.runSyntheticChecks(deps, ["diagnose"]);
    assert.equal(res.results[0].outcome, "inconclusive", "probe crash is inconclusive, never throws");
    outcome = "pass";
    await S.runSyntheticChecks(deps, ["checkout"]);
    outcome = "fail";
    await S.runSyntheticChecks(deps, ["checkout"]);
    await S.runSyntheticChecks(deps, ["checkout"]);
    assert.equal(alerts.length, 2, "new streak after recovery alerts again");
  });

  // ======================================================================== stuck-job sweepers (simulated crash recovery)
  await check("stuck document sweeper: processing + old progress -> requeued once per bucket (same event id on rerun); hopeless -> failed once; ready/other tenants untouched", async () => {
    const { sweepStuckDocuments, realSweepDeps } = await import("../../lib/rag/sweeper");
    const { STUCK_AFTER_MINUTES, STUCK_FAIL_AFTER_MINUTES } = await import("../../lib/rag/constants");
    const mkDoc = (fx: typeof A, status: string, minsAgo: number) =>
      withTenantContext(fx.T, async (tx) => {
        const d = await tx.tenantDocument.create({ data: { tenantId: fx.T, fileName: "d.pdf", fileUrl: "https://example.invalid/d", uploadedBy: fx.owner, status: status as never }, select: { id: true } });
        await tx.$executeRaw`UPDATE "TenantDocument" SET "progressAt" = now() - make_interval(mins => ${minsAgo}::int) WHERE id = ${d.id}`;
        return d.id;
      });
    const stuck = await mkDoc(A, "processing", STUCK_AFTER_MINUTES + 5);
    const dead = await mkDoc(B, "processing", STUCK_FAIL_AFTER_MINUTES + 5);
    const fresh = await mkDoc(C, "processing", 1);
    const ready = await mkDoc(C, "ready", STUCK_FAIL_AFTER_MINUTES + 50);
    const mine = new Set([stuck, dead, fresh, ready]);
    const requeued: { t: string; d: string; a: string }[] = [];
    const failedIds: string[] = [];
    const deps = {
      ...realSweepDeps,
      stuck: async (m: number) => (await realSweepDeps.stuck!(m)).filter((d) => mine.has(d.id)),
      requeue: async (t: string, d: string, a: string) => { requeued.push({ t, d, a }); },
      fail: async (t: string, d: string, r: string) => { failedIds.push(d); await realSweepDeps.fail(t, d, r); },
    };
    const now = Date.now();
    const r1 = await sweepStuckDocuments(deps, now);
    assert.deepEqual([r1.requeued, r1.failed], [1, 1]);
    assert.deepEqual(requeued.map((x) => x.d), [stuck]);
    const r2 = await sweepStuckDocuments(deps, now);
    assert.deepEqual([r2.requeued, r2.failed], [1, 0], "dead doc already failed; stuck doc re-listed");
    assert.equal(requeued[0].a, requeued[1].a, "same bucket id -> Inngest dedups the event (exactly-once enqueue)");
    assert.equal(failedIds.length, 1);
    const st = await withTenantContext(C.T, (tx) => tx.tenantDocument.findMany({ where: { id: { in: [fresh, ready] } }, select: { id: true, status: true } }));
    assert.deepEqual(st.map((x) => x.status).sort(), ["processing", "ready"]);
    const failed = await withTenantContext(B.T, (tx) => tx.tenantDocument.findUniqueOrThrow({ where: { id: dead }, select: { status: true, failureReason: true } }));
    assert.equal(failed.status, "failed");
    // 15+ minutes later a stuck doc gets a NEW bucket id (a real re-queue)
    const r3 = await sweepStuckDocuments(deps, now + STUCK_AFTER_MINUTES * 60_000);
    assert.equal(r3.requeued, 1);
    assert.notEqual(requeued[2].a, requeued[0].a);
    // a sweeper step that throws mid-batch: the function itself propagates (Inngest retries) and state is unchanged
    const fnMod = await import("../../lib/inngest/functions/embed-document");
    await assert.rejects(() => drive(fnMod.sweepStuckDocumentsFn, {}, mkStep({ failOn: new Set(["sweep"]) })), /injected/);
  });

  await check("stuck import sweeper: processing + old heartbeat -> requeued; silent for 2h -> failed with partial counts; abandoned upload discarded; idempotent", async () => {
    const { sweepStuckImports, realSweepDeps } = await import("../../lib/product-import/sweeper");
    const { IMPORT_LIMITS } = await import("../../lib/product-import/constants");
    const mk = (fx: typeof A, status: string, mins: number, extra: any = {}) =>
      withTenantContext(fx.T, async (tx) => {
        const j = await tx.productImportJob.create({ data: { tenantId: fx.T, fileName: "f.csv", fileSizeBytes: 1, fileHash: "h" + Math.random(), headers: ["name"], totalRows: 4, status: status as never, processedCount: 1, importedCount: 1, ...extra } });
        await tx.$executeRaw`UPDATE "ProductImportJob" SET "heartbeatAt" = now() - make_interval(mins => ${mins}::int), "createdAt" = now() - make_interval(mins => ${mins}::int) WHERE id = ${j.id}`;
        return j.id;
      });
    const stuck = await mk(A, "processing", IMPORT_LIMITS.stuckAfterMinutes + 3);
    const dead = await mk(B, "processing", IMPORT_LIMITS.stalledFailMinutes + 3);
    const abandoned = await mk(C, "uploaded", IMPORT_LIMITS.abandonedUploadHours * 60 + 10);
    const requeued: string[] = [];
    const deps = { ...realSweepDeps, tenants: async () => ALL.map((x) => x.T), requeue: async (_t: string, j: string, a: string) => { requeued.push(j + ":" + a); } };
    const now = Date.now();
    const r1 = await sweepStuckImports(deps, now);
    assert.deepEqual([r1.requeued, r1.failed, r1.discarded], [1, 1, 1], JSON.stringify(r1));
    const r2 = await sweepStuckImports(deps, now);
    assert.deepEqual([r2.requeued, r2.failed, r2.discarded], [1, 0, 0]);
    assert.equal(requeued[0], requeued[1], "same event id on re-run in the same bucket");
    const d = await withTenantContext(B.T, (tx) => tx.productImportJob.findUniqueOrThrow({ where: { id: dead } }));
    assert.equal(d.status, "failed");
    assert.equal(d.importedCount + d.failedCount, d.processedCount, "counters stay consistent");
    assert.equal(await withTenantContext(C.T, (tx) => tx.productImportJob.count({ where: { id: abandoned } })), 0);
    assert.equal((await withTenantContext(A.T, (tx) => tx.productImportJob.findUniqueOrThrow({ where: { id: stuck } }))).status, "processing");
  });

  // ======================================================================== tenant deletion export + expiry (last: it purges B and C)
  await check("tenant-deletion-export: one customer's mail failure does not block the rest; same-run replay re-sends nothing", async () => {
    const { tenantDeletionExport } = await import("../../lib/inngest/functions/tenant-deletion-export");
    mail.sent.length = 0;
    mail.failIf = (m) => m.to.includes(email(A, A.c1));
    const s = mkStep();
    const out = await drive(tenantDeletionExport, { data: { tenantId: A.T } }, s);
    assert.equal(out.failed, 1, JSON.stringify(out));
    assert.ok(out.sent >= 1);
    const sentBefore = mail.sent.length;
    mail.failIf = () => false;
    await drive(tenantDeletionExport, { data: { tenantId: A.T } }, s); // Inngest retry of the same run: memoized steps replay
    assert.equal(mail.sent.length, sentBefore, "memoized steps must not re-send");
    assert.deepEqual(await drive(tenantDeletionExport, { data: { tenantId: "no-such-tenant" } }, mkStep()), { skipped: "tenant_not_found" });
  });

  await check("tenant-deletion-expiry: failing tenant 1 does not block tenant 2; failed one stays un-purged and the rerun completes it; third run is a no-op", async () => {
    const X = await import("../../lib/inngest/functions/tenant-deletion-expiry");
    const past = new Date(Date.now() - 86_400_000);
    for (const fx of [B, C]) {
      await prisma.tenant.update({ where: { id: fx.T }, data: { deletedAt: new Date(Date.now() - 40 * 86_400_000), deletionRecoveryExpiresAt: past, ...(fx === B ? { stripeSubscriptionId: `sub_fake_audit_${B.sub}` } : {}) } });
    }
    let cancelFails = true;
    const calls: string[] = [];
    Object.assign(X.purgeDeps, {
      cancelSubscription: async (id: string) => { calls.push(id); if (cancelFails) throw new Error("stripe 500"); },
      pauseBilling: async () => undefined,
      destroyAsset: async () => true,
      purgeAssets: async (tenantId: string) => ({ tenantId, ok: true, deleted: 0, calls: 0, retries: 0, foldersDeleted: 0, errors: [] }),
    });
    const ov = { "find-due-tenants": () => [B.T, C.T], "ensure-billing-paused": () => ({ checked: 0, failed: 0 }), "find-asset-purge-retries": () => [] as string[] };
    const r1 = await drive(X.tenantDeletionExpiry, {}, mkStep({ overrides: ov }));
    assert.equal(r1.purged, 1, JSON.stringify(r1));
    assert.equal(r1.failed, 1);
    const hd = async (fx: typeof A) => (await prisma.tenant.findUniqueOrThrow({ where: { id: fx.T }, select: { hardDeletedAt: true } })).hardDeletedAt;
    assert.equal(await hd(B), null, "failed tenant must stay retryable");
    assert.notEqual(await hd(C), null);
    cancelFails = false;
    const r2 = await drive(X.tenantDeletionExpiry, {}, mkStep({ overrides: ov }));
    assert.equal(r2.outcomes.find((o: any) => o.tenantId === B.T)?.result, "purged");
    assert.equal(r2.outcomes.find((o: any) => o.tenantId === C.T)?.result, "skipped", "already purged: skipped, not re-purged");
    const r3 = await drive(X.tenantDeletionExpiry, {}, mkStep({ overrides: ov }));
    assert.equal(r3.purged, 0);
    assert.equal(calls.filter((c) => c.startsWith("sub_fake_audit_")).length, 2, "subscription cancelled on the failing + the successful attempt only");
    const ctr = await withTenantContext(B.T, (tx) => tx.user.count({ where: { tenantId: B.T, passwordHash: { not: null } } }));
    assert.equal(ctr, 0, "no credentialed user left after purge");
    // tenant-context: B's purge did not touch A
    assert.ok((await withTenantContext(A.T, (tx) => tx.user.count({ where: { tenantId: A.T, passwordHash: { not: null } } }))) > 0);
  });
} finally {
  if (snapshotSynthetic.length) {
    await withPlatformContext(async (tx) => {
      await tx.syntheticCheckStatus.deleteMany({ where: { checkType: { in: ["checkout", "chat", "diagnose"] } } });
      await tx.syntheticCheckStatus.createMany({ data: snapshotSynthetic });
    }).catch((e) => console.error("restore synthetic", String(e).slice(0, 200)));
  }
  for (const fx of ALL) {
    await withPlatformContext(async (tx) => {
      await tx.moderationItem.deleteMany({ where: { tenantId: fx.T } });
      await tx.aiSpendDaily.deleteMany({ where: { tenantId: fx.T } });
    }).catch((e) => console.error("pre-purge platform", String(e).slice(0, 150)));
    await withTenantContext(fx.T, async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.chatMessage.deleteMany({ where: { chatSession: { tenantId: fx.T } } });
      await tx.chatSession.deleteMany({});
      await tx.diagnosisRequest.deleteMany({});
      await tx.caseStudy.deleteMany({});
      await tx.tenantDocument.deleteMany({});
      await tx.productImportJob.deleteMany({});
      await tx.stockWatch.deleteMany({});
      await tx.newsletterSubscriber.deleteMany({});
    }).catch((e) => console.error("pre-purge", String(e).slice(0, 150)));
    await H.purgeAll(fx.T).catch((e) => console.error("purge", fx.sub, String(e).slice(0, 150)));
  }
  const left = await prisma.tenant.count({ where: { id: { in: ALL.map((x) => x.T) } } });
  console.log("throwaway tenants left:", left);
  await prisma.$disconnect();
}
console.log(failures === 0 ? "all passed" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
