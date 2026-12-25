// Real Neon (tag sp1): withTenantContext/withPlatformContext isolate tenants on POOLED connections under heavy interleaving, and no failure path
// (failed statement, timeout mid-transaction) leaves app.tenant_id set on a connection that is later reused. Also unit-tests the pool hooks
// (lib/db/pool-hooks.ts) against a fake pg client: deferred COMMIT only for pure reads, release held until the COMMIT settles, a failed COMMIT
// or a release inside an open transaction destroys the connection.
// Run: DB_ROUNDTRIP_OPT=1 npx tsx --env-file=.env.local tests/tenant-rbac/withtenantcontext-isolation-db.test.mts   (also run with the var unset)
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";

const TAG = "sp1";
const N_TENANTS = 4;

describe(`withTenantContext isolation on pooled connections (hooks ${process.env.DB_ROUNDTRIP_OPT === "1" ? "ON" : "OFF"})`, async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
  // @ts-ignore .mts helper import (run by tsx)
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  const ids: string[] = [];
  const stamp = Date.now().toString(36);

  before(async () => {
    for (let i = 0; i < N_TENANTS; i++) {
      const id = await createTenant(`${TAG}iso${i}${stamp}`, "business", `${TAG} iso ${i}`);
      ids.push(id);
      await withTenantContext(id, (tx) => tx.category.createMany({ data: [0, 1, 2].map((k) => ({ tenantId: id, name: `${TAG}-t${i}-c${k}` })) }));
    }
  });
  after(async () => {
    for (const id of ids) await purgeTenant(id).catch(() => 0);
    await prisma.$disconnect();
  });

  const leakProbe = async () => {
    // Plain (non-transactional) statements land on whatever pooled connections are idle: none may still carry a tenant/platform setting.
    const rows = await Promise.all(Array.from({ length: 24 }, () => prisma.$queryRaw<{ t: string | null; p: string | null }[]>`SELECT current_setting('app.tenant_id', true) AS t, current_setting('app.is_platform_context', true) AS p`));
    for (const r of rows) {
      assert.ok(!r[0].t, `app.tenant_id leaked onto a pooled connection: ${r[0].t}`);
      assert.ok(!r[0].p, `app.is_platform_context leaked: ${r[0].p}`);
    }
  };

  it("50 concurrent mixed-tenant calls each see only their own rows (RLS only, no tenantId filter)", async () => {
    const jobs = Array.from({ length: 50 }, (_, n) => {
      const i = (n * 7 + (n % 3)) % N_TENANTS;
      return withTenantContext(ids[i], async (tx) => {
        const first = await tx.category.findMany({ select: { name: true, tenantId: true } });
        if (n % 2 === 0) await new Promise((r) => setTimeout(r, 5 + (n % 5) * 7)); // interleave differently per call
        const [second, ctx] = await Promise.all([tx.category.count(), tx.$queryRaw<{ t: string }[]>`SELECT current_setting('app.tenant_id', true) AS t`]);
        return { i, first, second, ctx: ctx[0].t };
      });
    });
    const out = await Promise.all(jobs);
    for (const o of out) {
      assert.equal(o.first.length, 3, "exactly this tenant's three categories");
      assert.ok(o.first.every((c) => c.tenantId === ids[o.i] && c.name.startsWith(`${TAG}-t${o.i}-`)), "no foreign rows");
      assert.equal(o.second, 3);
      assert.equal(o.ctx, ids[o.i], "tenant setting inside the transaction is this call's tenant");
    }
    await leakProbe();
  });

  it("a mix of reads, writes and failures from different tenants never crosses (writes by tenant A are invisible to B)", async () => {
    const jobs = ids.flatMap((id, i) => [
      withTenantContext(id, async (tx) => (await tx.category.create({ data: { tenantId: id, name: `${TAG}-w${i}` } })).id),
      withTenantContext(id, (tx) => tx.category.count()),
      withTenantContext(id, async (tx) => { await tx.$executeRaw`SELECT 1/0`; }).then(() => "no-error", () => "failed-as-expected"),
    ]);
    const res = await Promise.all(jobs);
    assert.equal(res.filter((r) => r === "failed-as-expected").length, N_TENANTS);
    for (let i = 0; i < N_TENANTS; i++) {
      const names = await withTenantContext(ids[i], (tx) => tx.category.findMany({ select: { name: true } }));
      assert.equal(names.length, 4);
      assert.ok(names.every((c) => c.name.includes(`-t${i}-`) || c.name === `${TAG}-w${i}`));
    }
    await leakProbe();
  });

  it("a failed statement leaves no tenant id on the pooled connection (repeat to cycle the pool)", async () => {
    for (let round = 0; round < 3; round++) {
      await Promise.all(Array.from({ length: 14 }, (_, n) => withTenantContext(ids[n % N_TENANTS], async (tx) => { await tx.category.count(); await tx.$executeRaw`SELECT 1/0`; }).then(() => assert.fail("should have thrown"), () => undefined)));
      await leakProbe();
    }
  });

  it("a transaction that times out mid-flight does not leave its tenant on the connection", async () => {
    await Promise.all(
      Array.from({ length: 6 }, (_, n) =>
        prisma
          .$transaction(
            async (tx) => {
              await tx.$executeRaw`SELECT set_config('app.tenant_id', ${ids[n % N_TENANTS]}, true)`;
              await tx.$queryRaw`SELECT pg_sleep(4)`;
            },
            { maxWait: 15_000, timeout: 1_000 },
          )
          .then(() => assert.fail("expected timeout"), () => undefined),
      ),
    );
    await leakProbe();
  });

  it("platform context sees platform rows only inside its transaction and does not leak", async () => {
    await Promise.all(Array.from({ length: 12 }, (_, n) => (n % 2 ? withPlatformContext((tx) => tx.user.count({ where: { tenantId: null } })) : withTenantContext(ids[n % N_TENANTS], (tx) => tx.user.count()))));
    await leakProbe();
  });
});

describe("pool hooks against a fake pg client", { skip: process.env.DB_ROUNDTRIP_OPT !== "1" && "hooks are OFF (set DB_ROUNDTRIP_OPT=1)" }, async () => {
  // Fresh module instance for the fake pool (the real one is hooked through lib/prisma).
  const hooks = (await import(`../lib/db/pool-hooks.ts?fake=${Date.now()}`)) as typeof import("../../lib/db/pool-hooks");
  type Rec = { sent: string[]; released: unknown[]; failCommit?: boolean; commitGate?: () => void; hold?: boolean };
  function makePool(rec: Rec) {
    const client: Record<string, unknown> = {
      query: (config: unknown) => {
        const text = typeof config === "string" ? config : (config as { text: string }).text;
        rec.sent.push(text);
        if (text === "COMMIT") {
          return new Promise((res, rej) => {
            const done = () => (rec.failCommit ? rej(new Error("commit boom")) : res({ rows: [], fields: [], rowCount: null }));
            if (rec.hold) rec.commitGate = done;
            else setTimeout(done, 5);
          });
        }
        return Promise.resolve(text.startsWith("BEGIN;") ? [{ rowCount: null }, { rowCount: 1, rows: [], fields: [] }] : { rows: [], fields: [], rowCount: 1 });
      },
    };
    const pool = {
      connect: () => {
        client.release = (e?: unknown) => void rec.released.push(e ?? null);
        return Promise.resolve(client);
      },
    };
    hooks.hookPool(pool as never);
    return pool as unknown as { connect: () => Promise<{ query: (c: unknown, v?: unknown[]) => Promise<unknown>; release: (e?: unknown) => void }> };
  }
  const q = (text: string) => ({ text, rowMode: "array" });

  it("BEGIN + tenant set_config are merged into one statement; the id is only inlined when it matches the strict charset", async () => {
    const rec: Rec = { sent: [], released: [] };
    const c = await makePool(rec).connect();
    await c.query(q("BEGIN"));
    await c.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["tenant_abc-1"]);
    await c.query(q('SELECT "x" FROM "T"'));
    await c.query(q("COMMIT"));
    assert.deepEqual(rec.sent.slice(0, 2), ["BEGIN; SELECT set_config('app.tenant_id', 'tenant_abc-1', true)", 'SELECT "x" FROM "T"']);
    const rec2: Rec = { sent: [], released: [] };
    const c2 = await makePool(rec2).connect();
    await c2.query(q("BEGIN"));
    await c2.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["x'); DROP TABLE \"User\"; --"]);
    assert.deepEqual(rec2.sent, ["BEGIN", "SELECT set_config('app.tenant_id', $1, true)"], "unsafe id falls back to bind parameter, never interpolated");
  });

  it("pure-read COMMIT is deferred but release waits for it; a write keeps a synchronous COMMIT", async () => {
    const rec: Rec = { sent: [], released: [], hold: true };
    const c = await makePool(rec).connect();
    await c.query(q("BEGIN"));
    await c.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["t1"]);
    await c.query(q('SELECT 1 FROM "A"'));
    await c.query(q("COMMIT")); // returns immediately although the server has not answered
    c.release();
    assert.equal(rec.released.length, 0, "connection not returned while COMMIT is in flight");
    rec.commitGate!();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(rec.released, [null]);

    const rec2: Rec = { sent: [], released: [], hold: true };
    const c2 = await makePool(rec2).connect();
    await c2.query(q("BEGIN"));
    await c2.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["t1"]);
    await c2.query(q('INSERT INTO "A" DEFAULT VALUES'));
    let done = false;
    const p = c2.query(q("COMMIT")).then(() => (done = true));
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(done, false, "a write transaction awaits its COMMIT");
    rec2.commitGate!();
    await p;
  });

  it("FOR UPDATE and advisory locks are not treated as pure reads", async () => {
    for (const stmt of ['SELECT "id" FROM "P" FOR UPDATE', "SELECT pg_advisory_xact_lock(1)", "SELECT nextval('s')"]) {
      const rec: Rec = { sent: [], released: [], hold: true };
      const c = await makePool(rec).connect();
      await c.query(q("BEGIN"));
      await c.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["t1"]);
      await c.query(q(stmt));
      let done = false;
      const p = c.query(q("COMMIT")).then(() => (done = true));
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(done, false, stmt);
      rec.commitGate!();
      await p;
    }
  });

  it("a failed deferred COMMIT destroys the connection (release with an error)", async () => {
    const rec: Rec = { sent: [], released: [], failCommit: true };
    const c = await makePool(rec).connect();
    await c.query(q("BEGIN"));
    await c.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["t1"]);
    await c.query(q('SELECT 1 FROM "A"'));
    await c.query(q("COMMIT"));
    c.release();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(rec.released.length, 1);
    assert.ok(rec.released[0] instanceof Error, "released with the error so pg-pool destroys the client");
  });

  it("a connection released inside an open transaction is destroyed, never reused", async () => {
    const rec: Rec = { sent: [], released: [] };
    const c = await makePool(rec).connect();
    await c.query(q("BEGIN"));
    await c.query(q("SELECT set_config('app.tenant_id', $1, true)"), ["t1"]);
    c.release(); // abort mid-transaction (BEGIN was sent, no COMMIT/ROLLBACK)
    assert.ok(rec.released[0] instanceof Error);
  });

  it("ROLLBACK of a transaction whose BEGIN was never sent sends nothing", async () => {
    const rec: Rec = { sent: [], released: [] };
    const c = await makePool(rec).connect();
    await c.query(q("BEGIN"));
    await c.query(q("ROLLBACK"));
    assert.deepEqual(rec.sent, []);
  });
});
