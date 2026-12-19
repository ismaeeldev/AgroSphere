// DEV-ONLY (audit C): real invite -> accept -> login -> access for every role + privilege-escalation probes (aucc1).
import { createHash } from "node:crypto";
import { req, login } from "./audit-c-lib.mts";
const { withTenantContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const SUB = "aucc1";
const t = await prisma.tenant.findUnique({ where: { subdomain: SUB }, select: { id: true } });
const TID = t!.id;
const out: string[] = []; const log = (s: string) => { out.push(s); console.log(s); };
const owner = (await login(SUB, "demo@agrosphere.com"))!;
const admin = (await login(SUB, "admin@agrosphere.com"))!;
const PWD = "Zx!Invite-Pass-2026";
const ROLE_SETS: string[][] = [["tenant_admin"], ["order_manager"], ["finance_manager"], ["product_manager"], ["content_manager"], ["order_manager", "finance_manager"], ["product_manager", "content_manager"]];
const sessions: Record<string, string> = {};
for (const [k, e] of [["tenant_admin","auc-inv0"],["order_manager","auc-inv1"],["product_manager","auc-inv3"]] as const) { const c = await login(SUB, e + "@example.test", PWD); if (c) sessions[k] = c; }
{ const r = await req(SUB, "POST", "/api/dashboard/staff/invite", { cookie: owner, body: { email: "delivered+auccinv@resend.dev", roles: ["order_manager"] } }); log("invite to deliverable resend.dev addr -> " + r.status + " " + r.text.slice(0,100)); }
// escalation
const staff = (await req(SUB, "GET", "/api/dashboard/staff", { cookie: owner })).json;
const members = staff.activeStaff as any[];
log("staff list keys: " + Object.keys(staff).join(","));
const byEmail = (e: string) => members.find((m) => m.email === e);
const ownerRow = byEmail("demo@agrosphere.com"), adminRow = byEmail("admin@agrosphere.com"), pm = byEmail("auc-inv3@example.test"), om = byEmail("auc-inv1@example.test"), adm2 = byEmail("auc-inv0@example.test");
const R = async (label: string, m: string, p: string, c: string, body?: unknown) => { const r = await req(SUB, m, p, { cookie: c, body }); log(`${label}: ${r.status} ${r.text.slice(0, 110)}`); return r; };
await R("admin invites tenant_admin (expect 403)", "POST", "/api/dashboard/staff/invite", admin, { email: "auc-esc1@example.test", roles: ["tenant_admin"] });
await R("owner invites tenant_owner (expect 400)", "POST", "/api/dashboard/staff/invite", owner, { email: "auc-esc2@example.test", roles: ["tenant_owner"] });
await R("owner invites platform_owner (expect 400)", "POST", "/api/dashboard/staff/invite", owner, { email: "auc-esc3@example.test", roles: ["platform_owner"] });
await R("admin promotes PM to tenant_admin (expect 403)", "PATCH", `/api/dashboard/staff/${pm?.id}/role`, admin, { roles: ["tenant_admin"] });
await R("admin demotes other admin (expect 403)", "PATCH", `/api/dashboard/staff/${adm2?.id}/role`, admin, { roles: ["order_manager"] });
await R("admin removes other admin (expect 403)", "DELETE", `/api/dashboard/staff/${adm2?.id}`, admin);
await R("admin changes owner role (expect 404)", "PATCH", `/api/dashboard/staff/${ownerRow?.id}/role`, admin, { roles: ["order_manager"] });
await R("admin removes owner (expect 404/403)", "DELETE", `/api/dashboard/staff/${ownerRow?.id}`, admin);
await R("owner self-demote (expect 400)", "PATCH", `/api/dashboard/staff/${ownerRow?.id}/role`, owner, { roles: ["order_manager"] });
await R("owner self-remove (expect 400)", "DELETE", `/api/dashboard/staff/${ownerRow?.id}`, owner);
await R("admin self-demote (expect 400)", "PATCH", `/api/dashboard/staff/${adminRow?.id}/role`, admin, { roles: ["order_manager"] });
const pmC = sessions["product_manager"]; const omC = sessions["order_manager"];
if (pmC) { await R("PM tries PATCH own role to admin (expect 403)", "PATCH", `/api/dashboard/staff/${pm?.id}/role`, pmC, { roles: ["tenant_admin"] }); }
await R("owner role-edit with owner in roles (expect 400)", "PATCH", `/api/dashboard/staff/${pm?.id}/role`, owner, { roles: ["tenant_owner"] });
await R("owner role-edit mass-assign extra (tenantId/passwordHash)", "PATCH", `/api/dashboard/staff/${pm?.id}/role`, owner, { roles: ["product_manager"], tenantId: "x", passwordHash: "x", sessionVersion: 0 });
// role change takes effect immediately: PM -> content_manager
if (pmC) {
  await R("owner changes PM->content_manager", "PATCH", `/api/dashboard/staff/${pm?.id}/role`, owner, { roles: ["content_manager"] });
  await R("old PM session after demotion on products (expect 401/403)", "GET", "/api/dashboard/products?pageSize=1", pmC);
}
// removal kills session
if (omC) {
  await R("owner removes OM", "DELETE", `/api/dashboard/staff/${om?.id}`, owner);
  await R("removed OM old session orders (expect 401/403)", "GET", "/api/dashboard/orders?pageSize=1", omC);
  const l = await login(SUB, "auc-inv1@example.test", PWD); log(`removed OM re-login -> ${l ? "LOGGED IN" : "refused"}`);
  if (l) await R("removed OM fresh session orders (expect 401/403)", "GET", "/api/dashboard/orders?pageSize=1", l);
}
await prisma.$disconnect();
