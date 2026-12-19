/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const st = JSON.parse(readFileSync(process.env.D3_STATE!, "utf8"));
const H = "http://d3a.localhost:3300"; let n = Math.floor(Math.random() * 20000);
const call = async (path: string, o: any = {}) => { n++; const r = await fetch(H + path, { method: o.method ?? "GET", redirect: "manual", headers: { "content-type": "application/json", origin: H, "x-forwarded-for": `10.${90 + (n % 100)}.${n % 250}.11`, ...(o.cookie ? { cookie: o.cookie } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) }); const text = await r.text(); const sc = r.headers.getSetCookie?.() ?? []; const m = sc.map((c) => c.match(/agrosphere\.tenant-session-token=([^;]*)/)).find(Boolean); return { status: r.status, text, cookie: m ? `agrosphere.tenant-session-token=${m[1]}` : null }; };
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "d3a" }, select: { id: true } });
const ck = (await call("/api/customer/login", { method: "POST", body: { email: st.X.email, password: st.X.pw } })).cookie!;
const before = await withTenantContext(t.id, (tx) => tx.user.findUnique({ where: { id: st.X2.id }, select: { email: true, name: true, passwordHash: true } }));
const ec = await call("/api/storefront/profile/email-change", { method: "POST", cookie: ck, body: { userId: st.X2.id, id: st.X2.id, newEmail: "hack.d3@example.test", email: "hack.d3@example.test", password: st.X.pw, currentPassword: st.X.pw } });
const sec = await call("/api/storefront/profile/security", { method: "POST", cookie: ck, body: { userId: st.X2.id, currentPassword: st.X.pw, newPassword: "Hacked-pass-123", name: "HACKED" } });
const sec2 = await call("/api/storefront/profile/security", { method: "PUT", cookie: ck, body: { userId: st.X2.id, name: "HACKED" } });
const after = await withTenantContext(t.id, (tx) => tx.user.findUnique({ where: { id: st.X2.id }, select: { email: true, name: true, passwordHash: true } }));
console.log("email-change", ec.status, ec.text.slice(0, 120)); console.log("security POST", sec.status, sec.text.slice(0, 120)); console.log("security PUT", sec2.status);
console.log("X2 unchanged:", JSON.stringify(before) === JSON.stringify(after));
const own = await withTenantContext(t.id, (tx) => tx.user.findUnique({ where: { id: st.X.id }, select: { email: true, name: true } }));
console.log("X own row", JSON.stringify(own));
await prisma.$disconnect();
