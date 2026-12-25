// DEV-ONLY (audit A2): HTTP-level live checks against the prod build on :3300. Throwaway tenants only (prefix a2live), purged at the end.
//   npx tsx --env-file=.env.local scripts/audit/audit-a2-live.mts <super-admin-creds.json>
// Covers: signup submit end to end, reject -> reapply same subdomain, tenant host pages by lifecycle state, U-2 cookie behaviour and
// cross-host cookie reuse, platform MFA recovery code at login + step-up (single use), audit rows for the actions performed.
import { readFileSync } from "node:fs";
import { generate } from "otplib";
const { prisma } = await import("../../lib/prisma");
const { purgeTenant, createTenant } = await import("../../tests/helpers/r12i.mts");
const { replaceRecoveryCodes } = await import("../../lib/mfa-recovery");
const bcrypt = (await import("bcryptjs")).default;

const creds = JSON.parse(readFileSync(process.argv[2], "utf8")) as { email: string; pass: string; secret: string };
const ROOT = "localhost:3300";
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const out: Record<string, unknown> = {};
const rec = (k: string, v: unknown) => { out[k] = v; console.log(k, JSON.stringify(v)); };
const cookiesOf = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const rawCookies = (r: Response) => r.headers.getSetCookie();
const totp = async () => { for (;;) { const code = await generate({ secret: creds.secret }); if (code !== (globalThis as { __last?: string }).__last) { (globalThis as { __last?: string }).__last = code; return code; } await new Promise((r) => setTimeout(r, 2000)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const created: string[] = [];
const tag = "a2live" + Date.now().toString(36);

try {
  // ---- 1. signup submit end to end (public marketing host) ----
  const sub1 = tag + "a";
  const origin = `http://${ROOT}`;
  const draft = await fetch(`${origin}/api/get-started/save-draft`, { method: "POST", headers: { "content-type": "application/json", origin, "x-forwarded-for": ip() }, body: JSON.stringify({ companyName: "A2 Live Farm", desiredSubdomain: sub1, ownerName: "A2 Owner", ownerEmail: `${tag}@example.test`, businessCategory: "Agro inputs", selectedPlan: "standard", regulatoryDeclaration: true }) });
  rec("signup.saveDraft", { status: draft.status });
  const dc = cookiesOf(draft);
  const submit = await fetch(`${origin}/api/get-started/submit`, { method: "POST", headers: { "content-type": "application/json", origin, cookie: dc, "x-forwarded-for": ip() }, body: JSON.stringify({ acceptedTerms: true }) });
  const sj = (await submit.json().catch(() => ({}))) as Record<string, unknown>;
  rec("signup.submit", { status: submit.status, body: sj });
  const t1 = await prisma.tenant.findFirst({ where: { subdomain: sub1 }, select: { id: true, status: true, plan: true } });
  rec("signup.row", t1);
  if (t1) created.push(t1.id);
  const acc = t1 ? await prisma.$queryRaw<{ metadata: unknown }[]>`SELECT metadata FROM "AuditLog" WHERE action = 'tenant_terms_accepted' AND "targetId" = ${t1.id}` : [];
  rec("signup.termsAcceptanceAudit", acc[0]?.metadata ?? null);

  // ---- pending tenant host ----
  const pend = await fetch(`http://${sub1}.${ROOT}/`, { redirect: "manual" });
  rec("host.pending", { status: pend.status, store_unavailable: /unavailable/i.test(await pend.text()) });
  const pendApi = await fetch(`http://${sub1}.${ROOT}/api/storefront/products`, { redirect: "manual" });
  rec("host.pending.api", { status: pendApi.status });

  // ---- 2. platform login with TOTP, step-up, reject ----
  const adm = `http://admin.${ROOT}`;
  const login = await fetch(`${adm}/api/platform-auth/credentials-login`, { method: "POST", headers: { "content-type": "application/json", origin: adm, "x-forwarded-for": ip() }, body: JSON.stringify({ email: creds.email, password: creds.pass, totp: await totp() }) });
  rec("platform.login.totp", { status: login.status, cookieAttrs: rawCookies(login).map((c) => c.split(";").slice(1).map((s) => s.trim().split("=")[0]).join(",")) });
  const sess = cookiesOf(login);
  const su = await fetch(`${adm}/api/platform/mfa/step-up`, { method: "POST", headers: { "content-type": "application/json", origin: adm, cookie: sess }, body: JSON.stringify({ token: await totp() }) });
  const stepCookie = cookiesOf(su);
  rec("platform.stepup.totp", { status: su.status });
  if (t1) {
    const rej = await fetch(`${adm}/api/super-admin/tenants/${t1.id}/reject`, { method: "POST", headers: { "content-type": "application/json", origin: adm, cookie: `${sess}; ${stepCookie}` }, body: JSON.stringify({ reason: "A2 live test rejection: please correct details" }) });
    rec("reject", { status: rej.status, body: (await rej.text()).slice(0, 160) });
    const row = await prisma.tenant.findUnique({ where: { id: t1.id }, select: { subdomain: true, status: true } });
    rec("reject.row", row);
    // ---- 3. reapply with the SAME subdomain ----
    const chk = await fetch(`${origin}/api/get-started/check-subdomain?subdomain=${sub1}`, { headers: { "x-forwarded-for": ip() } });
    rec("reapply.checkSubdomain", { status: chk.status, body: (await chk.text()).slice(0, 80) });
    const d2 = await fetch(`${origin}/api/get-started/save-draft`, { method: "POST", headers: { "content-type": "application/json", origin, "x-forwarded-for": ip() }, body: JSON.stringify({ companyName: "A2 Live Farm", desiredSubdomain: sub1, ownerName: "A2 Owner", ownerEmail: `${tag}@example.test`, businessCategory: "Agro inputs", selectedPlan: "standard", regulatoryDeclaration: true }) });
    const s2 = await fetch(`${origin}/api/get-started/submit`, { method: "POST", headers: { "content-type": "application/json", origin, cookie: cookiesOf(d2), "x-forwarded-for": ip() }, body: JSON.stringify({ acceptedTerms: true }) });
    rec("reapply.submit", { status: s2.status, body: (await s2.text()).slice(0, 120) });
    const t2 = await prisma.tenant.findFirst({ where: { subdomain: sub1 }, select: { id: true, status: true } });
    rec("reapply.row", t2);
    if (t2) created.push(t2.id);
    const rejRows = await prisma.tenant.findMany({ where: { OR: [{ subdomain: { startsWith: "rejected-" }, ownerEmail: `${tag}@example.test` }] }, select: { id: true } });
    rejRows.forEach((r) => created.push(r.id));
  }

  // ---- 4. lifecycle host pages (throwaway tenant, DB state shifts; server L1 cache is 5 s) ----
  const sub2 = tag + "b";
  const t3 = await createTenant(sub2, "standard", "A2 Live Host");
  created.push(t3);
  const hostCheck = async (label: string) => {
    await sleep(6500);
    const home = await fetch(`http://${sub2}.${ROOT}/`, { redirect: "manual" });
    const api = await fetch(`http://${sub2}.${ROOT}/api/storefront/products`, { redirect: "manual" });
    const body = await home.text();
    rec(`host.${label}`, { home: home.status, api: api.status, retryAfter: home.headers.get("retry-after"), marker: /unavailable|suspended|not found|No such/i.exec(body)?.[0] ?? null });
  };
  await hostCheck("active");
  await prisma.tenant.update({ where: { id: t3 }, data: { status: "suspended", suspensionReason: "billing", suspendedAt: new Date() } });
  await hostCheck("suspended");
  await prisma.tenant.update({ where: { id: t3 }, data: { status: "active", suspensionReason: null, suspendedAt: null, deletedAt: new Date(), deletionRecoveryExpiresAt: new Date(Date.now() + 20 * 864e5) } });
  await hostCheck("softDeleted");
  await prisma.tenant.update({ where: { id: t3 }, data: { status: "active", deletedAt: null, deletionRecoveryExpiresAt: null, trialEndsAt: new Date(Date.now() - 30 * 864e5) } });
  await hostCheck("trialExpiredButActive");

  // ---- 5. trial job on a date-shifted tenant (real DB run of runTrialExpiry; Inngest dev server is not running on :8288) ----
  const { runTrialExpiry, decideTrialAction } = await import("../../lib/billing/trial");
  rec("trial.decide", decideTrialAction({ trialEndsAt: new Date(Date.now() - 30 * 864e5), trialReminderSentAt: null, stripeSubscriptionId: null, status: "active", isDemo: false } as never, new Date(), 3));
  const trialRes = await runTrialExpiry();
  const afterTrial = await prisma.tenant.findUnique({ where: { id: t3 }, select: { status: true, suspensionReason: true } });
  rec("trial.run", { result: trialRes, tenantAfter: afterTrial });

  // ---- 6. U-2: tenant owner cookie via HTTP login, reuse, cross-host ----
  const sub3 = tag + "c";
  const t4 = await createTenant(sub3, "standard", "A2 Live Cookie");
  created.push(t4);
  const sub4 = tag + "d";
  const t5 = await createTenant(sub4, "standard", "A2 Live Other");
  created.push(t5);
  const pw = "A2-Live-Passw0rd!x1";
  const { withTenantContext } = await import("../../lib/auth-db");
  const ownerEmail = `owner@${sub3}.example.test`;
  await withTenantContext(t4, (tx) => tx.user.create({ data: { tenantId: t4, roles: ["tenant_owner"], name: "A2 Owner", email: ownerEmail, passwordHash: bcrypt.hashSync(pw, 10), emailVerified: new Date() } }));
  const th = `http://${sub3}.${ROOT}`;
  const tl = await fetch(`${th}/api/auth/credentials-login`, { method: "POST", headers: { "content-type": "application/json", origin: th, "x-forwarded-for": ip() }, body: JSON.stringify({ email: ownerEmail, password: pw }) });
  const raw = rawCookies(tl);
  rec("u2.login", { status: tl.status, setCookie: raw.map((c) => c.replace(/=[^;]*/, "=<v>")) });
  const ck = cookiesOf(tl);
  const same = await fetch(`${th}/dashboard`, { headers: { cookie: ck }, redirect: "manual" });
  const none = await fetch(`${th}/dashboard`, { redirect: "manual" });
  rec("u2.sameHost.withCookieHeader", { status: same.status, location: same.headers.get("location") });
  rec("u2.sameHost.noCookie", { status: none.status, location: none.headers.get("location") });
  const other = await fetch(`http://${sub4}.${ROOT}/dashboard`, { headers: { cookie: ck }, redirect: "manual" });
  rec("u2.crossHost.otherTenant", { status: other.status, location: other.headers.get("location") });
  const adminTry = await fetch(`${adm}/super-admin`, { headers: { cookie: ck }, redirect: "manual" });
  rec("u2.crossHost.adminHost", { status: adminTry.status, location: adminTry.headers.get("location") });
  const apiOther = await fetch(`http://${sub4}.${ROOT}/api/dashboard/staff`, { headers: { cookie: ck }, redirect: "manual" });
  rec("u2.crossHost.otherTenantApi", { status: apiOther.status });

  // ---- 7. platform MFA recovery codes at login and step-up ----
  const sa = await prisma.user.findFirst({ where: { tenantId: null, email: creds.email }, select: { id: true } }).catch(() => null);
  const { withPlatformContext } = await import("../../lib/auth-db");
  const saId = sa?.id ?? (await withPlatformContext((tx) => tx.user.findFirst({ where: { tenantId: null, email: creds.email }, select: { id: true } })))?.id;
  if (saId) {
    const codes = await withPlatformContext((tx) => replaceRecoveryCodes(saId, tx as never));
    const rl = await fetch(`${adm}/api/platform-auth/credentials-login`, { method: "POST", headers: { "content-type": "application/json", origin: adm, "x-forwarded-for": ip() }, body: JSON.stringify({ email: creds.email, password: creds.pass, totp: codes[0] }) });
    rec("recovery.login.firstUse", { status: rl.status });
    const rl2 = await fetch(`${adm}/api/platform-auth/credentials-login`, { method: "POST", headers: { "content-type": "application/json", origin: adm, "x-forwarded-for": ip() }, body: JSON.stringify({ email: creds.email, password: creds.pass, totp: codes[0] }) });
    rec("recovery.login.reuse", { status: rl2.status });
    const s2 = cookiesOf(rl);
    const rsu = await fetch(`${adm}/api/platform/mfa/step-up`, { method: "POST", headers: { "content-type": "application/json", origin: adm, cookie: s2 }, body: JSON.stringify({ token: codes[1] }) });
    rec("recovery.stepup.firstUse", { status: rsu.status });
    const rsu2 = await fetch(`${adm}/api/platform/mfa/step-up`, { method: "POST", headers: { "content-type": "application/json", origin: adm, cookie: s2 }, body: JSON.stringify({ token: codes[1] }) });
    rec("recovery.stepup.reuse", { status: rsu2.status });
    const bad = await fetch(`${adm}/api/platform-auth/credentials-login`, { method: "POST", headers: { "content-type": "application/json", origin: adm, "x-forwarded-for": ip() }, body: JSON.stringify({ email: creds.email, password: creds.pass, totp: "ABCDEFGHJK" }) });
    rec("recovery.login.wrongCode", { status: bad.status });
  }

  // ---- 8. audit rows for what was done (prod build predates SD-104 auth events) ----
  const au = await prisma.$queryRaw<{ action: string; n: bigint }[]>`SELECT action, count(*)::bigint AS n FROM "AuditLog" WHERE "createdAt" > now() - interval '20 minutes' GROUP BY action ORDER BY action`;
  rec("audit.last20min", au.map((a) => `${a.action}:${a.n}`));
} finally {
  for (const id of [...new Set(created)]) await purgeTenant(id).catch((e) => console.error("purge failed", String(e).slice(0, 120)));
  const left = await prisma.tenant.count({ where: { OR: [{ subdomain: { startsWith: tag } }, { subdomain: { startsWith: "rejected-" }, ownerEmail: `${tag}@example.test` }] } });
  console.log("leftover tenants:", left);
  await prisma.$disconnect();
}
process.exit(0);
