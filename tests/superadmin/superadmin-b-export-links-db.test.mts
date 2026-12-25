// Audit B-11: tenant-deletion customer export links. Throwaway tenant + 2 customers (purged). No email is sent (injected sender).
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-export-links-db.test.mts
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const L = await import("../../lib/customer-export-links");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const route = await import("../../app/api/data-export/[token]/route");
const { NextRequest } = await import("next/server");
let failed = 0;
const check = (n: string, c: boolean, d = "") => { console.log(`${c ? "ok  " : "FAIL"} - ${n}${d ? `  [${d}]` : ""}`); if (!c) failed++; };
const run = Date.now().toString(36);
const T = await createTenant(`sab-ex-${run}`, "standard", `sab ex ${run}`);
const U1 = `sabex_u1_${run}`, U2 = `sabex_u2_${run}`;
const dl = async (tok: string) => { const r = await route.GET(new NextRequest(`http://localhost:3000/api/data-export/${tok}`), { params: Promise.resolve({ token: tok }) } as never); return { status: r.status, text: await r.text() }; };
try {
  await withTenantContext(T, async (tx) => {
    await tx.user.create({ data: { id: U1, tenantId: T, roles: ["customer"], name: "Alice Ex", email: `${U1}@example.test`, passwordHash: "x" } });
    await tx.user.create({ data: { id: U2, tenantId: T, roles: ["customer"], name: "Bob Ex", email: `${U2}@example.test`, passwordHash: "x" } });
  });
  const exp = L.exportExpiry(new Date(Date.now() + 30 * 86_400_000));
  check("expiry = recovery window end + 30 days", Math.round((exp.getTime() - Date.now()) / 86_400_000) === 60);
  const l1 = (await L.prepareExportLink(T, U1, exp))!, l2 = (await L.prepareExportLink(T, U2, exp))!;
  check("link per customer, distinct tokens", !!l1 && !!l2 && l1.rawToken !== l2.rawToken);
  const stored = await withPlatformContext((tx) => tx.customerExportLink.findUnique({ where: { id: l1.id } }));
  check("only the token HASH is stored", stored!.tokenHash === L.hashExportToken(l1.rawToken) && stored!.tokenHash !== l1.rawToken);

  // failed send persisted, then retried (rotated token, old token dead)
  const failSend = (async () => { throw new Error("resend down a@b.c"); }) as never;
  const ctx = { customerEmail: `${U1}@example.test`, customerName: "Alice Ex", tenantName: "T", deletionDate: null };
  check("send failure -> failed", (await L.deliverExportLink(l1.id, l1.rawToken, ctx, failSend)) === "failed");
  let row = await withPlatformContext((tx) => tx.customerExportLink.findUnique({ where: { id: l1.id } }));
  check("failure persisted without PII (error class only)", row!.status === "failed" && row!.attempts === 1 && row!.lastError === "Error");
  check("failed link is queued for retry", (await L.linksNeedingRetry()).some((x) => x.id === l1.id));
  const sent: { exportUrl?: string; idempotencyKey?: string }[] = [];
  const okSend = (async (p: { exportUrl?: string; idempotencyKey?: string }) => { sent.push(p); }) as never;
  const oldTok = l1.rawToken;
  const re = await withPlatformContext((tx) => tx.customerExportLink.findUnique({ where: { id: l1.id }, select: { id: true, archive: true } }));
  // retry path (uses the real sender unless injected): rotate token then deliver with injected sender
  const newTok = L.newExportToken();
  await withPlatformContext((tx) => tx.customerExportLink.update({ where: { id: l1.id }, data: { tokenHash: L.hashExportToken(newTok) } }));
  check("retry delivers", (await L.deliverExportLink(l1.id, newTok, ctx, okSend)) === "sent" && sent[0].exportUrl!.endsWith(`/api/data-export/${newTok}`) && sent[0].idempotencyKey === `export-link:${l1.id}:2`);
  check("account.email is in the stored archive for retries", !!(re!.archive as { account?: { email?: string } }).account?.email);
  check("replay of prepare after sent is a no-op", (await L.prepareExportLink(T, U1, exp)) === null);

  // download: single-customer scope
  const d1 = await dl(newTok);
  const body1 = JSON.parse(d1.text);
  check("download returns ONLY that customer's data", d1.status === 200 && body1.account.email === `${U1}@example.test` && !d1.text.includes(U2));
  check("rotated-out token no longer works", (await dl(oldTok)).status === 404);
  check("garbage token -> 404, no DB lookup needed", (await dl("short")).status === 404);
  check("secrets are not in the archive", !/passwordHash|mfaSecret/.test(d1.text));

  // expiry
  await withPlatformContext((tx) => tx.customerExportLink.update({ where: { id: l2.id }, data: { expiresAt: new Date(Date.now() - 1000) } }));
  check("expired link -> 410", (await dl(l2.rawToken)).status === 410);
  check("purge removes expired links", (await L.purgeExpiredExportLinks()) >= 1 && !(await withPlatformContext((tx) => tx.customerExportLink.findUnique({ where: { id: l2.id } }))));

  // restore cancels and wipes
  const n = await L.cancelExportLinksForTenant(T);
  row = await withPlatformContext((tx) => tx.customerExportLink.findUnique({ where: { id: l1.id } }));
  check("restore cancels links and erases the archive", n >= 1 && row!.status === "cancelled" && JSON.stringify(row!.archive) === "{}");
  check("cancelled link no longer downloads (token hash destroyed -> 404)", (await dl(newTok)).status === 404);
  check("cancelled link is never retried", !(await L.linksNeedingRetry()).some((x) => x.id === l1.id));
} finally {
  await withPlatformContext((tx) => tx.customerExportLink.deleteMany({ where: { tenantId: T } })).catch(() => undefined);
  await purgeTenant(T);
  await prisma.$disconnect();
}
if (failed) { console.error(`${failed} FAILED`); process.exit(1); }
console.log("all passed");
