/* eslint-disable @typescript-eslint/no-explicit-any -- dev QA script talking to ad-hoc JSON */
// QA: live customer-account isolation matrix against tenants qcia / qcib.
// Run: npx tsx --env-file=.env.local scripts/audit/qa-cust-iso-live.mts
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { rotateSignupVerificationToken } = await import("../../lib/email-verification");
const { generateHashedToken } = await import("../../lib/password-reset");
const A = "qcia", B = "qcib";
const BASE = (s: string) => `http://${s}.localhost:3000`;
const tid: Record<string, string> = {};
for (const s of [A, B]) tid[s] = (await prisma.tenant.findUniqueOrThrow({ where: { subdomain: s }, select: { id: true } })).id;
const results: Array<[string, boolean, string]> = [];
const rec = (name: string, ok: boolean, ev: string) => { results.push([name, ok, ev]); console.log(ok ? "PASS" : "FAIL", name, "|", ev); };
let ipn = 10;
async function call(sub: string, path: string, o: { method?: string; body?: unknown; cookie?: string; raw?: string } = {}) {
  const t0 = Date.now();
  ipn++;
  const r = await fetch(BASE(sub) + path, {
    method: o.method ?? "POST", redirect: "manual",
    headers: { "content-type": "application/json", origin: BASE(sub), "x-forwarded-for": `10.9.${ipn % 250}.${(ipn * 7) % 250}`, ...(o.cookie ? { cookie: o.cookie } : {}) },
    body: o.method === "GET" ? undefined : (o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body))),
  });
  const text = await r.text(); const ms = Date.now() - t0;
  const sc = r.headers.getSetCookie?.() ?? [];
  const m = sc.map((c) => c.match(/agrosphere\.tenant-session-token=([^;]*)/)).find(Boolean);
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, text, json, ms, cookie: m ? `agrosphere.tenant-session-token=${m[1]}` : null };
}
const rnd = Date.now().toString(36);
const E = `qc.${rnd}@example.test`;
const PA = "Alpha-pass-111", PB = "Bravo-pass-222";
const uRow = (s: string, email = E) => withTenantContext(tid[s], (tx) => tx.user.findFirst({ where: { email, tenantId: tid[s] }, select: { id: true, emailVerified: true, roles: true, passwordHash: true } }));
const verify = async (s: string, email = E) => { const u = await uRow(s, email); const tok = await rotateSignupVerificationToken(tid[s], u!.id); return call(s, "/api/customer/verify-email/confirm", { body: { token: tok } }); };
const shape = (r: { json: any }) => JSON.stringify({ ...r.json, email: "x", cartMerged: "x" });

// (1)
const a1 = await call(A, "/api/customer/signup", { body: { name: "Alice A", email: E, password: PA } });
rec("1 signup A", a1.status === 200 && a1.json?.status === "verification_sent" && !!a1.cookie, `${a1.status} ${a1.text} cookie=${!!a1.cookie}`);
const vA = await verify(A);
rec("1 verify A", vA.status === 200 && vA.json?.ok, `${vA.status} ${vA.text}`);
const la = await call(A, "/api/customer/login", { body: { email: E, password: PA } });
rec("1 login A", la.status === 200 && !!la.cookie, `${la.status} ${la.text}`);
let sessA = la.cookie!;
const addrA = await call(A, "/api/storefront/profile/addresses", { method: "GET", cookie: sessA });
rec("1 session works on A (addresses 200)", addrA.status === 200, `${addrA.status} ${addrA.text.slice(0, 80)}`);

// (2)
const b1 = await call(B, "/api/customer/signup", { body: { name: "Bob B", email: E, password: PB } });
rec("2 signup B same email", b1.status === 200 && b1.json?.status === "verification_sent", `${b1.status} ${b1.text}`);
const ua = await uRow(A), ub = await uRow(B);
rec("2 separate user rows", !!ua && !!ub && ua.id !== ub.id, `A=${ua?.id} B=${ub?.id}`);
await verify(B);
const lb = await call(B, "/api/customer/login", { body: { email: E, password: PB } });
rec("2 login B own pw", lb.status === 200 && !!lb.cookie, `${lb.status} ${lb.text}`);
let sessB = lb.cookie!;
const x1 = await call(B, "/api/customer/login", { body: { email: E, password: PA } });
const x2 = await call(A, "/api/customer/login", { body: { email: E, password: PB } });
rec("2 A pw fails on B / B pw fails on A", x1.status === 401 && x2.status === 401, `${x1.status} ${x2.status}`);
const cx1 = await call(B, "/api/storefront/profile/addresses", { method: "GET", cookie: sessA });
const cx2 = await call(A, "/api/storefront/profile/addresses", { method: "GET", cookie: sessB });
rec("2 cookies not valid cross-store", cx1.status === 401 && cx2.status === 401, `A-cookie@B=${cx1.status} B-cookie@A=${cx2.status}`);
// cross-presenting a cookie deliberately destroys that session (SRS 5.1.2), so log in again
sessA = (await call(A, "/api/customer/login", { body: { email: E, password: PA } })).cookie!;
sessB = (await call(B, "/api/customer/login", { body: { email: E, password: PB } })).cookie!;
const mk = await call(A, "/api/storefront/profile/addresses", { cookie: sessA, body: { label: "Home", fullName: "Alice A", phone: "+254700000001", line1: "1 A Street", line2: "", city: "Nairobi", region: "Nairobi", postalCode: "00100", country: "KE", isDefault: true } });
console.log("addr create", mk.status, mk.text.slice(0, 160));
const gA = await call(A, "/api/storefront/profile/addresses", { method: "GET", cookie: sessA });
const gB = await call(B, "/api/storefront/profile/addresses", { method: "GET", cookie: sessB });
rec("2 addresses not shared", gA.json?.addresses?.length === 1 && gB.json?.addresses?.length === 0, `A=${gA.json?.addresses?.length} B=${gB.json?.addresses?.length}`);
for (const [s, c] of [[A, sessA], [B, sessB]] as const) {
  const p = await fetch(BASE(s) + "/profile", { headers: { cookie: c }, redirect: "manual" }); const h = await p.text();
  const own = s === A ? "Alice A" : "Bob B", other = s === A ? "Bob B" : "Alice A";
  rec(`2 profile page ${s}`, p.status === 200 && h.includes(own) && !h.includes(other) && (s === A ? h.includes("1 A Street") : !h.includes("1 A Street")), `status ${p.status} own=${h.includes(own)} other=${h.includes(other)}`);
}
const rls = await withTenantContext(tid[A], (tx) => tx.user.findMany({ where: { email: E }, select: { id: true, tenantId: true } }));
const rls2 = await withTenantContext(tid[A], (tx) => tx.user.findFirst({ where: { id: ub!.id } }));
rec("RLS: tenant A ctx cannot see B user", rls.length === 1 && rls[0].tenantId === tid[A] && rls2 === null, `rows=${rls.length} byId(B)=${rls2}`);

// (3)
const newE = `qc.new.${rnd}@example.test`;
const nw = await call(A, "/api/customer/signup", { body: { name: "New N", email: newE, password: "Whatever-123" } });
const dA = await call(A, "/api/customer/signup", { body: { name: "Mallory", email: E, password: "Mallory-pass-9" } });
const dB = await call(B, "/api/customer/signup", { body: { name: "Mallory", email: E, password: "Mallory-pass-9" } });
rec("3 dup body/status identical to new", dA.status === nw.status && dB.status === nw.status && shape(dA) === shape(nw) && shape(dB) === shape(nw), `new=${nw.text} dupA=${dA.text} dupB=${dB.text}`);
rec("3 timing class (info)", true, `new=${nw.ms}ms dupA=${dA.ms}ms dupB=${dB.ms}ms`);
rec("3 Set-Cookie parity (enumeration oracle)", (!!nw.cookie) === (!!dA.cookie), `new sets session cookie=${!!nw.cookie}; dup sets=${!!dA.cookie}`);
const ua2 = await uRow(A);
rec("3 dup did not alter A account", ua2!.passwordHash === ua!.passwordHash, "hash unchanged");
const la2 = await call(A, "/api/customer/login", { body: { email: E, password: PA } });
rec("3 orig pw still works", la2.status === 200, `${la2.status}`);

// (4)
const U = `qc.unv.${rnd}@example.test`;
const u1 = await call(A, "/api/customer/signup", { body: { name: "Una", email: U, password: "Unver-pass-1" } });
const uc = () => withTenantContext(tid[A], (tx) => tx.emailVerificationToken.count({ where: { tenantId: tid[A], user: { email: U } } }));
const c0 = await uc();
const u2 = await call(A, "/api/customer/signup", { body: { name: "Una", email: U, password: "Other-pass-22" } });
const c1 = await uc();
const nUsers = await withTenantContext(tid[A], (tx) => tx.user.count({ where: { email: U } }));
rec("4 unverified dup: same body, 1 user, token rotated", u2.status === 200 && shape(u2) === shape(u1) && nUsers === 1 && c1 === c0 + 1, `${u2.text} users=${nUsers} tokens ${c0}->${c1}`);
const lu = await call(A, "/api/customer/login", { body: { email: U, password: "Other-pass-22" } });
rec("4 dup does not overwrite password", lu.status === 401, `login w/ attacker pw ${lu.status}`);
let last = c1; const seq: number[] = [];
for (let i = 0; i < 4; i++) { await call(A, "/api/customer/signup", { body: { name: "Una", email: U, password: "Other-pass-22" } }); const c = await uc(); seq.push(c - last); last = c; }
rec("4 rate limit stops token rotation (3/15min)", seq[3] === 0, `token deltas ${JSON.stringify(seq)}`);
const rs = await call(A, "/api/customer/verify-email/resend", { body: { email: U } });
rec("4 resend endpoint 429 after budget", rs.status === 429, `${rs.status} ${rs.text.slice(0, 100)}`);

// (5)
const vars = [E.toUpperCase(), E + " ", "  " + E, `qc.${rnd}+tag@example.test`];
const vr: string[] = [];
for (const v of vars) { const r = await call(A, "/api/customer/signup", { body: { name: "V", email: v, password: "Variant-pass-1" } }); vr.push(`${JSON.stringify(v)}=${r.status}`); }
const cnt = await withTenantContext(tid[A], (tx) => tx.user.findMany({ where: { email: { startsWith: `qc.${rnd}` } }, select: { email: true } }));
const emails = cnt.map((x) => x.email).sort();
rec("5 case/space variants collapse to E; plus-address distinct", emails.length === 2 && emails.includes(E) && emails.includes(`qc.${rnd}+tag@example.test`), `${vr.join(" ")} rows=${JSON.stringify(emails)}`);
const lv = await call(A, "/api/customer/login", { body: { email: "  " + E.toUpperCase() + " ", password: PA } });
rec("5 login with upper/space variant", lv.status === 200, `${lv.status}`);

// (6)
const rq = await call(A, "/api/auth/reset-password/request", { body: { email: E } });
await new Promise((r) => setTimeout(r, 15000)); // let after() finish rotating tokens
const { rawToken, hashed } = generateHashedToken();
await withTenantContext(tid[A], (tx) => tx.passwordResetToken.create({ data: { userId: ua!.id, token: hashed, expiresAt: new Date(Date.now() + 3600e3) } as any }));
const crossTok = await call(B, "/api/auth/reset-password/confirm", { body: { token: rawToken, newPassword: "Hijack-pass-1" } });
const rc = await call(A, "/api/auth/reset-password/confirm", { body: { token: rawToken, newPassword: "Alpha-NEW-pass-3" } });
const oldB = await call(B, "/api/customer/login", { body: { email: E, password: PB } });
const newA = await call(A, "/api/customer/login", { body: { email: E, password: "Alpha-NEW-pass-3" } });
const oldA = await call(A, "/api/customer/login", { body: { email: E, password: PA } });
const stale = await call(A, "/api/storefront/profile/addresses", { method: "GET", cookie: sessA });
const bSess = await call(B, "/api/storefront/profile/addresses", { method: "GET", cookie: sessB });
rec("6 reset A leaves B alone", rq.status === 200 && crossTok.status >= 400 && rc.status === 200 && oldB.status === 200 && newA.status === 200 && oldA.status === 401 && bSess.status === 200, `req=${rq.status} tokenOnB=${crossTok.status} confirmA=${rc.status} B-oldpw=${oldB.status} A-new=${newA.status} A-old=${oldA.status} A-oldSession=${stale.status} B-session=${bSess.status}`);

// (7)
const R = `qc.race.${rnd}@example.test`;
const race = await Promise.all(Array.from({ length: 6 }, () => call(B, "/api/customer/signup", { body: { name: "Racer", email: R, password: "Race-pass-1234" } })));
const rn = await withTenantContext(tid[B], (tx) => tx.user.count({ where: { email: R } }));
rec("7 concurrent signup race", rn === 1 && race.every((r) => r.status === 200), `users=${rn} statuses=${race.map((r) => r.status)} sameBody=${new Set(race.map(shape)).size === 1}`);

// (8)
const S = `qc.staff.${rnd}@example.test`;
const staff = await withTenantContext(tid[A], (tx) => tx.user.create({ data: { tenantId: tid[A], email: S, name: "Staffer", passwordHash: "$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234", roles: ["tenant_owner"], emailVerified: new Date() } as any, select: { id: true, roles: true, passwordHash: true } }));
const sg = await call(A, "/api/customer/signup", { body: { name: "Imposter", email: S, password: "Imposter-pass-1" } });
const st2 = await uRow(A, S);
const sl = await call(A, "/api/customer/login", { body: { email: S, password: "Imposter-pass-1" } });
rec("8 customer signup on staff email", sg.status === 200 && shape(sg) === shape(nw) && !sg.cookie && st2!.passwordHash === staff.passwordHash && JSON.stringify(st2!.roles) === JSON.stringify(staff.roles) && sl.status === 401, `${sg.text} cookie=${!!sg.cookie} roles=${st2!.roles} login=${sl.status}`);

// (9)
const big = "x".repeat(100000);
const cases: Array<[string, any]> = [
  ["bad email", { name: "N", email: "nope", password: "Valid-pass-1" }],
  ["weak pw", { name: "N", email: "w@example.test", password: "short" }],
  ["missing", {}],
  ["pw 129", { name: "N", email: "w@example.test", password: "p".repeat(129) }],
  ["huge name", { name: big, email: "w@example.test", password: "Valid-pass-1" }],
  ["huge email", { name: "N", email: big + "@example.test", password: "Valid-pass-1" }],
  ["nul email", { name: "N", email: "a\u0000b@example.test", password: "Valid-pass-1" }],
  ["array fields", { name: ["a"], email: ["a@b.co"], password: ["x"] }],
];
const out: string[] = []; let ok9 = true;
for (const [n, b] of cases) { const r = await call(A, "/api/customer/signup", { body: b }); ok9 &&= r.status === 400 || r.status === 413; out.push(`${n}:${r.status}`); }
const bj = await call(A, "/api/customer/signup", { raw: "{not json" }); out.push(`badjson:${bj.status}`); ok9 &&= bj.status === 400;
const bigBody = await call(A, "/api/customer/signup", { raw: JSON.stringify({ name: "n", email: "a@b.co", password: big }) }); out.push(`bigpw:${bigBody.status}`); ok9 &&= bigBody.status === 400 || bigBody.status === 413;
rec("9 validation", ok9, out.join(" "));

console.log("\nSUMMARY", results.filter((r) => !r[1]).length, "failed of", results.length);
await prisma.$disconnect();
