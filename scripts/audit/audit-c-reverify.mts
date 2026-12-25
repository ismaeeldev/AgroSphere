import { createHash } from "node:crypto";
import { req, login } from "./audit-c-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const S = "aucc1";
const t = (await prisma.tenant.findUnique({ where: { subdomain: S }, select: { id: true } }))!;
const owner = (await login(S, "demo@agrosphere.com"))!, admin = (await login(S, "admin@agrosphere.com"))!;
const P = async (l: string, r: any) => console.log(l, r.status, r.text.slice(0, 110));
// C-001
await P("C-001 weak 'password' (expect 400)", await req(S, "POST", "/api/dashboard/account/password", { cookie: admin, body: { currentPassword: "AgroDemo2026!", newPassword: "password" } }));
await P("C-001 11 chars (expect 400)", await req(S, "POST", "/api/dashboard/account/password", { cookie: admin, body: { currentPassword: "AgroDemo2026!", newPassword: "Abcdef!2345" } }));
await P("C-001 common 'password1234' 12 (expect 400)", await req(S, "POST", "/api/dashboard/account/password", { cookie: admin, body: { currentPassword: "AgroDemo2026!", newPassword: "password1234" } }));
// invite accept short
const mk = async (email: string, roles: string[]) => { await req(S, "POST", "/api/dashboard/staff/invite", { cookie: owner, body: { email, roles } }); const raw = "tok" + Math.random().toString(36).slice(2) + Date.now(); await withTenantContext(t.id, (tx) => tx.staffInvite.updateMany({ where: { tenantId: t.id, email, acceptedAt: null }, data: { token: createHash("sha256").update(raw).digest("hex") } })); return raw; };
const raw = await mk("delivered+aucc3@resend.dev", ["order_manager"]);
await P("C-001 accept 8 chars (expect 400)", await req(S, "POST", "/api/dashboard/staff/accept-invite", { body: { token: raw, password: "Abcd!234" } }));
await P("C-001 accept strong 12 (expect 200)", await req(S, "POST", "/api/dashboard/staff/accept-invite", { body: { token: raw, password: "Zx!Invite-Pass-2026" } }));
// C-006 reset route as staff
const u = (await withTenantContext(t.id, (tx) => tx.user.findFirst({ where: { tenantId: t.id, email: "finance@agrosphere.com" }, select: { id: true } })))!;
const rr = "rst" + "a".repeat(40);
const mkTok = async (tok: string) => withTenantContext(t.id, (tx) => tx.passwordResetToken.create({ data: { userId: u.id, token: createHash("sha256").update(tok).digest("hex"), expiresAt: new Date(Date.now() + 3600e3) } }));
console.log("reset token regex:", "check"); 
await mkTok(rr);
await P("C-006 staff reset 8 chars (expect 400)", await req(S, "POST", "/api/auth/reset-password/confirm", { body: { token: rr, newPassword: "Abcd!234x" }, }).catch((e) => ({ status: 0, text: String(e) })));
// C-002 live actions
const cat = (await req(S, "POST", "/api/dashboard/categories", { cookie: owner, body: { name: "AUC Cat", icon: (await req(S, "GET", "/api/dashboard/categories", { cookie: owner })).json.categories[0].icon } }));
console.log("category create", cat.status); const cid = cat.json?.category?.id;
if (cid) { await req(S, "PATCH", `/api/dashboard/categories/${cid}`, { cookie: owner, body: { name: "AUC Cat B", icon: cat.json.category.icon } }); await req(S, "DELETE", `/api/dashboard/categories/${cid}`, { cookie: owner }); }
await P("restock", await req(S, "PATCH", "/api/dashboard/products/dm_aucc1_bprd_agr-ins-001/restock", { cookie: owner, body: { stock: 77 } }));
const rv = (await req(S, "GET", "/api/dashboard/reviews", { cookie: owner })).json.reviews[0]; console.log("review", rv?.id, rv?.productId);
if (rv) { await P("hide", await req(S, "PATCH", `/api/dashboard/products/${rv.productId}/reviews/${rv.id}`, { cookie: owner, body: { action: "hide" } })); await P("respond", await req(S, "POST", `/api/dashboard/products/${rv.productId}/reviews/${rv.id}/respond`, { cookie: owner, body: { response: "thanks" } })); await P("delete", await req(S, "DELETE", `/api/dashboard/products/${rv.productId}/reviews/${rv.id}`, { cookie: owner })); }
const doc = (await req(S, "GET", "/api/dashboard/ai/documents", { cookie: owner })).json; const d0 = (doc.documents ?? doc.items ?? [])[0]; console.log("doc", d0?.id, d0?.status);
if (d0) await P("doc delete", await req(S, "DELETE", `/api/dashboard/ai/documents/${d0.id}`, { cookie: owner }));
await P("digest toggle", await req(S, "PATCH", "/api/dashboard/settings/low-stock-digest", { cookie: owner, body: { enabled: true } }));
const a = (await req(S, "GET", "/api/dashboard/audit?limit=30", { cookie: owner })).json; const rows = a.rows ?? a.entries ?? a.items ?? [];
console.log("AUDIT actions:", rows.map((x: any) => x.action).join(","));
await prisma.$disconnect();
