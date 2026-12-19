/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
const { prisma } = await import("../../../lib/prisma");
const { withTenantContext } = await import("../../../lib/auth-db");
const st = JSON.parse(readFileSync(process.env.D3_STATE!, "utf8"));
const H = "http://d3a.localhost:3300", HB = "http://d3b.localhost:3300"; let n = Math.floor(Math.random() * 20000);
const call = async (path: string, o: any = {}) => { n++; const base = o.base ?? H; const r = await fetch(base + path, { method: o.method ?? "GET", redirect: "manual", headers: { "content-type": "application/json", origin: base, "x-forwarded-for": `10.${90 + (n % 100)}.${n % 250}.9`, ...(o.cookie ? { cookie: o.cookie } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) }); const text = await r.text(); const sc = r.headers.getSetCookie?.() ?? []; const m = sc.map((c) => c.match(/agrosphere\.tenant-session-token=([^;]*)/)).find(Boolean); return { status: r.status, text, cookie: m ? `agrosphere.tenant-session-token=${m[1]}` : null }; };
const t = await prisma.tenant.findUniqueOrThrow({ where: { subdomain: "d3a" }, select: { id: true } });
const l = await call("/api/customer/login", { method: "POST", body: { email: st.X.email, password: st.X.pw } });
const ck = l.cookie!;
const alive = async (lab: string) => console.log(lab, "session", (await call("/api/storefront/profile/addresses", { cookie: ck })).status);
await alive("after login");
const lA = await withTenantContext(t.id, (tx) => tx.officerTenantListing.findFirst({ where: { tenantId: t.id }, select: { id: true } }));
await call(`/api/storefront/field-officers/${lA!.id}/reveal-contact`, { method: "POST", cookie: ck, body: {} }); await alive("after reveal-contact");
await call(`/api/storefront/orders/${st.OX}/status`, { cookie: ck }); await alive("after own status");
await call(`/api/storefront/products/${st.prodA}/reviews`, { method: "POST", cookie: ck, body: { rating: 4, body: "Second try review text for the same order here." } }); await alive("after review");
await call(`/api/storefront/profile/export`, { method: "POST", cookie: ck, body: {} }); await alive("after export");
await call(`/api/storefront/products/${st.prodA}/reviews`, { base: HB, method: "POST", cookie: ck, body: { rating: 4, body: "x".repeat(30) } }); await alive("after cross-host presenting (expected burned by design)");
await prisma.$disconnect();
