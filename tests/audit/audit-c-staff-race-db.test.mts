// Audit C-007: staff removal / role change serialise on the target user row.
//  (a) two parallel DELETEs of the same staff member must decrement Tenant.staffSeatsUsed exactly ONCE (was twice -> seat cap under-count);
//  (b) a role PATCH racing a DELETE must not resurrect a removed member (roles [] overwritten by the PATCH).
// Real handlers, ONE throwaway tenant, purged. Run: npx tsx --env-file=.env.local tests/audit/audit-c-staff-race-db.test.mts
import assert from "node:assert/strict";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const sub = `auditcs-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const del = await import("../../app/api/dashboard/staff/[id]/route");
const role = await import("../../app/api/dashboard/staff/[id]/role/route");
const T = await createTenant(sub, "business", `auditc staff ${run}`);
const OWNER = `auditcs_owner_${run}`;
const mk = (n: number) => `auditcs_s${n}_${run}`;
const seats = async () => Number((await prisma.tenant.findUnique({ where: { id: T }, select: { staffSeatsUsed: true } }))!.staffSeatsUsed);
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
try {
  await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: OWNER, tenantId: T, roles: ["tenant_owner"], name: "owner", email: `${OWNER}@example.test`, passwordHash: "x" } });
    for (let i = 1; i <= 4; i++) await tx.user.create({ data: { id: mk(i), tenantId: T, roles: ["product_manager"], name: `s${i}`, email: `${mk(i)}@example.test`, passwordHash: "x" } });
  });
  await prisma.tenant.update({ where: { id: T }, data: { staffSeatsUsed: 5 } });
  actAs({ id: OWNER, tenantId: T, roles: ["tenant_owner"] });
  const base = { tenantId: T, subdomain: sub };
  // (a) 6 parallel DELETEs of the same member
  const rs = await Promise.all(Array.from({ length: 6 }, () => call(del, { ...base, method: "DELETE", params: { id: mk(1) } })));
  const ok = rs.filter((r) => r.status === 200).length;
  check("(a) exactly one DELETE succeeds", ok === 1, `statuses=${rs.map((r) => r.status)}`);
  check("(a) seat counter decremented once (5 -> 4)", (await seats()) === 4, `seats=${await seats()}`);
  // (b) PATCH racing DELETE on member 2, repeated: a removed member must never end with roles again
  let resurrected = 0;
  for (let i = 0; i < 6; i++) {
    const id = mk(2);
    await withTenantContext(T, (tx) => tx.user.update({ where: { id }, data: { roles: ["product_manager"] } }));
    const out = await Promise.all([
      call(del, { ...base, method: "DELETE", params: { id } }),
      call(role, { ...base, method: "PATCH", params: { id }, body: { roles: ["content_manager"] } }),
    ]);
    const roles = (await withTenantContext(T, (tx) => tx.user.findUnique({ where: { id }, select: { roles: true } })))!.roles;
    const deleted = out[0].status === 200;
    if (deleted && roles.length > 0) resurrected++;
  }
  check("(b) PATCH never resurrects a member removed by a concurrent DELETE", resurrected === 0, `resurrected=${resurrected}/6`);
  // (c) DETERMINISTIC lock proof (the parallel runs above cannot reproduce the race on a serialising dev connection): another transaction holds
  // the target row; a DELETE must WAIT for it (the FOR UPDATE), then see the roles already cleared and answer 404 without touching the seat counter.
  await prisma.tenant.update({ where: { id: T }, data: { staffSeatsUsed: 5 } });
  const before = await seats();
  let release!: () => void;
  const hold = new Promise<void>((r) => { release = r; });
  let locked!: () => void;
  const gotLock = new Promise<void>((r) => { locked = r; });
  const holder = withTenantContext(T, async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${mk(3)} FOR UPDATE`;
    locked();
    await hold;
    await tx.user.update({ where: { id: mk(3) }, data: { roles: [] } });
  }, { timeout: 60_000 });
  await gotLock;
  let settled = false;
  const pending = call(del, { ...base, method: "DELETE", params: { id: mk(3) } }).then((r) => { settled = true; return r; });
  await new Promise((r) => setTimeout(r, 2500));
  check("(c) DELETE waits while another transaction holds the target row lock", settled === false);
  release();
  await holder;
  const waited = await pending;
  check("(c) after the holder clears the roles, the waiting DELETE answers 404", waited.status === 404, `status=${waited.status}`);
  check("(c) the seat counter was not decremented by the loser", (await seats()) === before, `before=${before} now=${await seats()}`);
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
