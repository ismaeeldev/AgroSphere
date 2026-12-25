// DEV-ONLY (audit C round 5): live API checks against the prod build on a THROWAWAY tenant (default aucc1).
//   npx tsx --env-file=.env.local scripts/audit/audit-c5-live.mts
import { createHash, randomBytes } from "node:crypto";
import { generate } from "otplib";
import { PW, req, login } from "./audit-c-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { hashSessionToken } = await import("../../lib/auth/session-token").catch(() => ({ hashSessionToken: null as any }));
const SUB = process.env.AUCC_SUB ?? "aucc1";
if (SUB === "demo") throw new Error("never the demo tenant");
import { appendFileSync } from "node:fs";
const log = (s: string) => { console.log(s); appendFileSync("scripts/_c5live3.out", s + "\n"); };
const tenant = await prisma.tenant.findFirstOrThrow({ where: { subdomain: SUB }, select: { id: true } });
const T = tenant.id;
const OWNER = "demo@agrosphere.com";
const cookieOf = (r: any) => ([] as string[]).concat(r.headers["set-cookie"] ?? []).map((c: string) => c.split(";")[0]).join("; ");
const merge = (a: string, b: string) => {
  const m = new Map<string, string>();
  for (const part of `${a}; ${b}`.split("; ")) { const i = part.indexOf("="); if (i > 0) m.set(part.slice(0, i), part.slice(i + 1)); }
  return [...m].map(([k, v]) => `${k}=${v}`).join("; ");
};

let ck = "";
if (!process.env.SKIP_MFA) {
// ---------- 1. MFA enrolment with recovery codes ----------
ck = (await login(SUB, OWNER))!;
const setup = await req(SUB, "POST", "/api/dashboard/mfa/setup", { cookie: ck, body: {} });
log(`MFA setup -> ${setup.status}, secret present ${!!setup.json?.secret}`);
const secret: string = setup.json.secret;
const pending = merge(ck, cookieOf(setup));
const verify = await req(SUB, "POST", "/api/dashboard/mfa/verify", { cookie: pending, body: { token: await generate({ secret }) } });
const codes: string[] = verify.json?.recoveryCodes ?? [];
log(`MFA verify -> ${verify.status}, recovery codes returned: ${codes.length} (format sample ${codes[0]?.replace(/./g, (c, i) => (i < 2 ? c : "*"))})`);
const rows = [{ n: await withTenantContext(T, (tx) => tx.mfaRecoveryCode.count({ where: { user: { email: OWNER, tenantId: T } } })).catch((e) => "err " + String(e).slice(0, 80)) }];
log(`recovery rows in DB: ${rows[0].n}; codes stored hashed (no plaintext check below)`);
const audit1 = await withTenantContext(T, (tx) => tx.auditLog.count({ where: { tenantId: T, action: "account_mfa_enrolled" } }));
log(`audit account_mfa_enrolled rows: ${audit1}`);

// session version bumped on enrol -> old cookie must be dead; log in again
const old = await req(SUB, "GET", "/api/dashboard/staff", { cookie: ck });
log(`old session after enrol -> ${old.status} (expect 401)`);
ck = (await login(SUB, OWNER))!;

// regenerate with a current TOTP (wait for the next 30s window to avoid the replay guard)
await new Promise((r) => setTimeout(r, 30000 - (Date.now() % 30000) + 1500));
const regen = await req(SUB, "POST", "/api/dashboard/mfa/recovery-codes", { cookie: ck, body: { token: await generate({ secret }) } });
const codes2: string[] = regen.json?.recoveryCodes ?? regen.json?.codes ?? [];
log(`regenerate -> ${regen.status}, new codes ${codes2.length}, any overlap with old set: ${codes2.some((c) => codes.includes(c))}`);

// old recovery code must no longer work for step-up (mfa/reset needs password + code)
const oldTry = await req(SUB, "POST", "/api/dashboard/mfa/reset", { cookie: ck, body: { password: PW, totp: codes[0] } });
log(`step-up with OLD (invalidated) recovery code -> ${oldTry.status} ${oldTry.json?.error} (expect 400 invalid_code)`);
const wrongTotp = await req(SUB, "POST", "/api/dashboard/mfa/reset", { cookie: ck, body: { password: PW, totp: "000000" } });
log(`step-up with wrong TOTP -> ${wrongTotp.status} ${wrongTotp.json?.error}`);
const newTry = await req(SUB, "POST", "/api/dashboard/mfa/reset", { cookie: ck, body: { password: PW, totp: codes2[0] } });
log(`step-up (mfa reset) with NEW recovery code -> ${newTry.status} ${JSON.stringify(newTry.json)}`);
const usedAudit = await withTenantContext(T, (tx) => tx.auditLog.count({ where: { tenantId: T, action: "account_mfa_recovery_code_used" } }));
const regenAudit = await withTenantContext(T, (tx) => tx.auditLog.count({ where: { tenantId: T, action: "account_mfa_recovery_codes_regenerated" } }));
log(`audit recovery_code_used: ${usedAudit}, recovery_codes_regenerated: ${regenAudit}`);

}
// ---------- 2. session idle expiry ----------
if (process.env.SKIP_IDLE) { log("idle skipped"); } else {
ck = (await login(SUB, OWNER))!;
const tokenCookie = ck.split("; ").find((c) => /session-token/.test(c));
if (tokenCookie && hashSessionToken) {
  const raw = decodeURIComponent(tokenCookie.slice(tokenCookie.indexOf("=") + 1));
  const ok1 = await req(SUB, "GET", "/api/dashboard/staff", { cookie: ck });
  await prisma.session.updateMany({ where: { sessionToken: hashSessionToken(raw) }, data: { expires: new Date(Date.now() - 60_000) } });
  const dead = await req(SUB, "GET", "/api/dashboard/staff", { cookie: ck });
  const page = await req(SUB, "GET", "/dashboard", { cookie: ck });
  log(`idle expiry: before ${ok1.status}; after expires<now API ${dead.status}; /dashboard ${page.status} -> ${page.headers.location ?? ""}`);
} else log("idle expiry: session cookie / hash helper not found, SKIPPED " + (tokenCookie ? "" : "no cookie"));

}
// ---------- 3. seat cap N / N+1 on accept ----------
log("logging in owner2");
const owner2 = (await login(SUB, OWNER))!;
log("owner2 ok " + !!owner2);
const ownerId = (await withTenantContext(T, (tx) => tx.user.findFirstOrThrow({ where: { tenantId: T, email: OWNER } }))).id;
const used = (await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { staffSeatsUsed: true } })).staffSeatsUsed;
await prisma.tenant.update({ where: { id: T }, data: { staffSeatCap: used + 1 } });
const mkInvite = async (email: string) => {
  const raw = randomBytes(24).toString("hex");
  await withTenantContext(T, (tx) => tx.staffInvite.create({ data: { tenantId: T, email, roles: ["order_manager"], token: createHash("sha256").update(raw).digest("hex"), expiresAt: new Date(Date.now() + 3600_000), invitedBy: ownerId } }));
  return raw;
};
const t1 = await mkInvite("c5-seat1@example.test"), t2 = await mkInvite("c5-seat2@example.test");
const a1 = await req(SUB, "POST", "/api/dashboard/staff/accept-invite", { body: { token: t1, password: "Str0ng-Seat-Pass-77!", name: "Seat One" } });
const a2 = await req(SUB, "POST", "/api/dashboard/staff/accept-invite", { body: { token: t2, password: "Str0ng-Seat-Pass-78!", name: "Seat Two" } });
const after = await prisma.tenant.findUniqueOrThrow({ where: { id: T }, select: { staffSeatsUsed: true, staffSeatCap: true } });
log(`seat cap ${used + 1} (used ${used}): accept #N -> ${a1.status}; accept #N+1 -> ${a2.status} ${a2.json?.error}; seats now ${after.staffSeatsUsed}/${after.staffSeatCap}`);
await prisma.tenant.update({ where: { id: T }, data: { staffSeatCap: used + 20 } });

// ---------- 4. order ship -> delivered ----------
const ordersR = await req(SUB, "GET", "/api/dashboard/orders?view=all", { cookie: owner2 });
const ord = (ordersR.json?.orders ?? ordersR.json?.items ?? []) as any[];
const proc = ord.find((o) => o.status === "payment_confirmed") ?? ord.find((o) => o.status === "processing");
if (proc) {
  const seq = proc.status === "payment_confirmed" ? ["processing", "shipped", "delivered"] : ["shipped", "delivered"];
  for (const to of seq) {
    const r = await req(SUB, "POST", `/api/dashboard/orders/${proc.id}/transition`, { cookie: owner2, body: { toStatus: to, ...(to === "shipped" ? { trackingNumber: "1Z999", trackingCarrier: "UPS" } : {}) } });
    log(`order ${proc.id.slice(-8)} -> ${to}: ${r.status} ${r.json?.error ?? ""}`);
  }
  const fin = await withTenantContext(T, (tx) => tx.order.findUniqueOrThrow({ where: { id: proc.id } }));
  log(`final status ${fin.status}; deliveredAt column present on row: ${"deliveredAt" in fin} (prod build predates the column, expected null: ${fin.deliveredAt})`);
  const bad = await req(SUB, "POST", `/api/dashboard/orders/${proc.id}/transition`, { cookie: owner2, body: { toStatus: "processing" } });
  log(`delivered -> processing (illegal) -> ${bad.status} ${bad.json?.error ?? ""}`);
} else log("order flow: no payment_confirmed order found; keys " + Object.keys(ordersR.json ?? {}));

// ---------- 5. analytics reconciliation (finance vs DB, export vs list) ----------
for (const range of ["7d", "30d", "90d", "ytd"]) {
  const f = await req(SUB, "GET", `/api/dashboard/finance/overview?range=${range}`, { cookie: owner2 });
  const s = f.json?.summary ?? f.json?.kpis ?? f.json;
  log(`finance ${range}: ${f.status} revenue=${s?.revenue ?? s?.totalRevenue} orders=${s?.orders ?? s?.orderCount} aov=${s?.aov} refunded=${s?.refunded}`);
}
const dbRev = await withTenantContext(T, (tx) => tx.$queryRawUnsafe<any[]>(`SELECT COALESCE(SUM(total - "refundedAmount"),0)::float8 rev, COUNT(*)::int n FROM "Order" WHERE "tenantId"=$1 AND status IN ('payment_confirmed','payment_confirmed_oversold','processing','shipped','delivered') AND "createdAt" >= now() - interval '90 days'`, T));
log(`DB recompute 90d (simple statuses): rev=${dbRev[0].rev} orders=${dbRev[0].n}`);
const exAll = await req(SUB, "GET", "/api/dashboard/orders/export?view=all", { cookie: owner2 });
const total = await withTenantContext(T, (tx) => tx.order.count({ where: { tenantId: T } }));
log(`orders export view=all rows=${exAll.headers["x-export-row-count"]} vs DB ${total}; filename ${exAll.headers["content-disposition"]}`);
const exDef = await req(SUB, "GET", "/api/dashboard/orders/export", { cookie: owner2 });
log(`orders export default view rows=${exDef.headers["x-export-row-count"]} (active only), header X-Export-View=${exDef.headers["x-export-view"] ?? "absent (prod build predates fix)"}`);

// ---------- 6. soft-delete visibility ----------
const prods0 = (await req(SUB, "GET", "/api/dashboard/products", { cookie: owner2 })).json;
const list0: any[] = prods0?.products ?? prods0?.items ?? [];
const victim = list0[0];
if (victim) {
  const del = await req(SUB, "DELETE", `/api/dashboard/products/${victim.id}`, { cookie: owner2 });
  const prods1 = (await req(SUB, "GET", "/api/dashboard/products", { cookie: owner2 })).json;
  const list1: any[] = prods1?.products ?? prods1?.items ?? [];
  const exp = await req(SUB, "GET", "/api/dashboard/products/export", { cookie: owner2 });
  log(`soft-delete product: DELETE ${del.status}; list ${list0.length} -> ${list1.length}, still listed: ${list1.some((p) => p.id === victim.id)}; total field ${prods0?.total} -> ${prods1?.total}; export status ${exp.status} contains name: ${exp.text.includes(victim.name)}`);
}

// ---------- 7. delete account / data export ----------
for (const p of ["/api/dashboard/account/delete", "/api/dashboard/account/export", "/api/customer/account/delete", "/api/dashboard/account/data-export"]) {
  const r = await req(SUB, "GET", p, { cookie: owner2 });
  log(`probe ${p} -> ${r.status}`);
}
await prisma.$disconnect();
