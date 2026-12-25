/* eslint-disable @typescript-eslint/no-explicit-any -- dev QA script */
// Final live verification (items 2,3,4,5,6) on throwaway tenant d3a (scripts/_scratch/_d3/tenants.mts create). Never touches demo.
//   npx tsx --env-file=.env.local scripts/_scratch/_d3/final.mts
import { writeFileSync } from "node:fs";
const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const { rotateSignupVerificationToken } = await import("../../../lib/email-verification");
const { createTenantResetToken } = await import("../../../lib/password-reset");
const { cleanEmailSubject } = await import("../../../lib/resend");
const PORT = process.env.D3_PORT ?? "3300";
const SUB = "d3a";
const BASE = `http://${SUB}.localhost:${PORT}`;
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: SUB }, select: { id: true, plan: true, storageUsedBytes: true } });
const tid = t.id;
const rec = (n: string, ok: boolean, ev = "") => console.log(ok ? "PASS" : "FAIL", n, "|", ev);
let n = Math.floor(Math.random() * 20000);
async function call(path: string, o: { method?: string; body?: unknown; cookie?: string; raw?: BodyInit } = {}) {
  n++;
  const r = await fetch(BASE + path, { method: o.method ?? "GET", redirect: "manual", headers: { ...(o.raw ? {} : { "content-type": "application/json" }), origin: BASE, "x-forwarded-for": `10.${130 + (n % 100)}.${Math.floor(n / 250) % 250}.${n % 250}`, ...(o.cookie ? { cookie: o.cookie } : {}) }, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* html */ }
  const sc = r.headers.getSetCookie?.() ?? []; const m = sc.map((c) => c.match(/agrosphere\.tenant-session-token=([^;]*)/)).find(Boolean);
  return { status: r.status, text, json, cookie: m && m[1] ? `agrosphere.tenant-session-token=${m[1]}` : null, headers: r.headers };
}
const rnd = Date.now().toString(36);
async function signup(name: string) {
  const email = `fin.${name.toLowerCase()}.${rnd}@example.test`, pw = "Fin-pass-" + rnd + "Z9";
  const s = await call("/api/customer/signup", { method: "POST", body: { name, email, password: pw } });
  let u: { id: string } | null = null;
  for (let i = 0; i < 40 && !u; i++) { u = await withTenantContext(tid, (tx) => tx.user.findFirst({ where: { email, tenantId: tid }, select: { id: true } })); if (!u) await new Promise((r) => setTimeout(r, 1500)); }
  if (!u) throw new Error("no user " + s.status + s.text);
  return { email, pw, id: u.id, signup: s };
}
const login = async (email: string, password: string) => { let l = await call("/api/customer/login", { method: "POST", body: { email, password } }); for (let i = 0; i < 4 && l.status >= 500; i++) { await new Promise((r) => setTimeout(r, 3000)); l = await call("/api/customer/login", { method: "POST", body: { email, password } }); } return l; };

// ---- (2) B-009 / B-010
const P = await signup("Pia");
console.log("signup P status", P.signup.status, "cookie?", !!P.signup.cookie);
const tokP = await rotateSignupVerificationToken(tid, P.id);
const vP = await call("/api/customer/verify-email/confirm", { method: "POST", cookie: P.signup.cookie ?? undefined, body: { token: tokP } });
const meP = await call("/api/storefront/profile/export", { cookie: P.signup.cookie ?? undefined });
const lP = await login(P.email, P.pw);
rec("B-009 same-browser verify keeps session", vP.status === 200 && meP.status === 200 && !!lP.cookie, `confirm=${vP.status} ${vP.text.slice(0, 100)} sessionAfter=${meP.status} passwordLogin=${lP.status}`);
const ckP = lP.cookie ?? P.signup.cookie ?? undefined;
const bad = await call("/api/storefront/profile/email-change", { method: "POST", cookie: ckP, body: { email: `fin.new1.${rnd}@example.test`, currentPassword: "Wrong-pass-1234" } });
rec("B-010 wrong current password", bad.status === 403 && bad.json?.error === "invalid_credentials", `${bad.status} ${bad.text.slice(0, 140)}`);
const good = await call("/api/storefront/profile/email-change", { method: "POST", cookie: ckP, body: { email: `fin.new2.${rnd}@example.test`, currentPassword: P.pw } });
rec("B-010 right current password passes gate", good.status === 200 || good.status === 502 || good.status === 202, `${good.status} ${good.text.slice(0, 140)}${good.status === 502 ? " (mail provider 502 acceptable; gate passed)" : ""}`);
const Q = await signup("Quin");
const tokQ = await rotateSignupVerificationToken(tid, Q.id);
const vQ = await call("/api/customer/verify-email/confirm", { method: "POST", body: { token: tokQ } });
const lQ = await login(Q.email, Q.pw);
const qrow = await withTenantContext(tid, (tx) => tx.user.findUnique({ where: { id: Q.id }, select: { passwordHash: true, emailVerified: true } }));
rec("B-009 other-context verify clears password", vQ.status === 200 && !lQ.cookie && !qrow?.passwordHash, `confirm=${vQ.status} ${JSON.stringify(vQ.json)?.slice(0, 120)} oldPwLogin=${lQ.status} hashNull=${!qrow?.passwordHash} verified=${!!qrow?.emailVerified}`);
const before = await prisma.passwordResetToken.count({ where: { userId: Q.id } });
const fr = await call("/api/auth/reset-password/request", { method: "POST", body: { email: Q.email } });
await new Promise((r) => setTimeout(r, 6000));
const after = await prisma.passwordResetToken.count({ where: { userId: Q.id } });
const rt = await createTenantResetToken(Q.email, tid);
const newPw = "Fin-new-" + rnd + "Q7";
const rc = await call("/api/auth/reset-password/confirm", { method: "POST", body: { token: rt!.rawToken, newPassword: newPw } });
const lQ2 = await login(Q.email, newPw);
rec("B-009 Forgot password works", fr.status === 200 && after > before && rc.status === 200 && !!lQ2.cookie, `request=${fr.status} tokenRows ${before}->${after} confirm=${rc.status} login=${lQ2.status}`);

// ---- (5) D-009 unit
const subj = cleanEmailSubject(["Order confirmed - Evil", String.fromCharCode(13,10), "Bcc: x@y.z", String.fromCharCode(0x2028), "Store", String.fromCharCode(0)].join(""));
rec("D-009 email subject single line", ![13,10,0x2028,0x2029,0].some((c) => subj.includes(String.fromCharCode(c))), JSON.stringify(subj));

// ---- (6) C3-001/002 and (4) D-008
const R = await signup("Ruth");
await rotateSignupVerificationToken(tid, R.id).then((tk) => call("/api/customer/verify-email/confirm", { method: "POST", body: { token: tk } }));
const prod = await withTenantContext(tid, (tx) => tx.product.findFirstOrThrow({ where: { tenantId: tid, isActive: true }, select: { id: true } }));
const mkOrder = (cust: string, status: any, name: string, itemName: string) => withTenantContext(tid, (tx) => tx.order.create({ data: { tenantId: tid, customerId: cust, status, subtotal: 10, tax: 0, total: 10, applicationFeeAmount: 0, shippingAddress: { fullName: name, line1: "Čaršija 5 ул. Ленина", city: "Zürich", country: "CH" }, items: { create: [{ productId: prod.id, name: itemName, price: 10, quantity: 1 }] } } as any, select: { id: true } }));
const UNI = "Zoë Łukasz Иван Петров 😀";
const ordR = await mkOrder(R.id, "delivered", UNI, "Çafé Ünïcode Привет 🌱 Fertilizer – “Premium”");
const rt2 = await createTenantResetToken(R.email, tid);
await call("/api/auth/reset-password/confirm", { method: "POST", body: { token: rt2!.rawToken, newPassword: R.pw } });
const lR2 = await login(R.email, R.pw);
console.log("R login", lR2.status);
const ckR = lR2.cookie!;
const inv = await call(`/api/storefront/profile/orders/${ordR.id}/invoice`, { method: "POST", cookie: ckR });
console.log("invoice", inv.status, inv.text.slice(0, 200));
if (inv.json?.pdfUrl) {
  const pr = await fetch(inv.json.pdfUrl); const buf = Buffer.from(await pr.arrayBuffer());
  writeFileSync(process.env.D3_PDF ?? "final-invoice.pdf", buf);
  const txt = buf.toString("latin1");
  const strings = [...txt.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => m[1]);
  console.log("pdf http", pr.status, "bytes", buf.length, "header", txt.slice(0, 8));
  console.log("PDF TEXT:", strings.join(" | ").slice(0, 1500));
  rec("D-008 PDF renders", pr.status === 200 && txt.startsWith("%PDF") && /Cafe|Unicode|Privet/i.test(strings.join(" ")), "see text above");
}
const dk = "fin-conf-" + rnd;
await withTenantContext(tid, (tx) => tx.notificationOutbox.create({ data: { tenantId: tid, kind: "order_confirmation_email", dedupeKey: dk, payload: { orderId: ordR.id, customerEmail: R.email, customerName: "Ruth", shippingAddress: { line1: "x" } }, status: "pending" } }));
const [d1, d2] = await Promise.all([call("/api/storefront/profile/delete-account", { method: "POST", cookie: ckR, body: { confirmation: R.email } }), call("/api/storefront/profile/delete-account", { method: "POST", cookie: ckR, body: { confirmation: R.email } })]);
const ob = await withTenantContext(tid, (tx) => tx.notificationOutbox.count({ where: { tenantId: tid, dedupeKey: dk } }));
const au = await withTenantContext(tid, (tx) => tx.auditLog.count({ where: { tenantId: tid, action: "CUSTOMER_ACCOUNT_ERASED", targetId: R.id } }));
rec("C3-001/002 delete w/ pending outbox + double submit", ob === 0 && au === 1 && [d1.status, d2.status].filter((s) => s === 200).length === 1, `statuses ${d1.status}/${d2.status} outboxRows=${ob} auditRows=${au}`);

// ---- (3) C-017 quota
const ol = await call("/api/auth/credentials-login", { method: "POST", body: { email: "demo@agrosphere.com", password: "AgroDemo2026!" } });
const ockm = (ol.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).filter((c) => /session/i.test(c)).join("; ");
console.log("owner login", ol.status, "plan", t.plan);
const { resolveStorageCapBytes } = await import("../../../lib/storage-quota");
const cap = await resolveStorageCapBytes(tid);
const orig = t.storageUsedBytes;
try {
  await prisma.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = ${cap ?? 2147483648} WHERE id = ${tid}`;
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n" + "x".repeat(500));
  const fd = new FormData(); fd.append("file", new Blob([pdf], { type: "application/pdf" }), "cap.pdf");
  const up = await call("/api/dashboard/ai/documents", { method: "POST", cookie: ockm, raw: fd });
  rec("C-017 RAG upload at cap", up.status === 409 && up.json?.error === "storage_quota_exceeded", `${up.status} ${up.text.slice(0, 160)} cap=${cap}`);
} finally { await prisma.$executeRaw`UPDATE "Tenant" SET "storageUsedBytes" = ${orig} WHERE id = ${tid}`; }
await prisma.$disconnect();
