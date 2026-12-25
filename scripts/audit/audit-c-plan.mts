// DEV-ONLY (audit C): plan/quota enforcement on aucc2 (downgrade to startup / standard, N and N+1 seats, module gates).
import { createHash } from "node:crypto";
import { req, login } from "./audit-c-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext, withTenantContext } = await import("../../lib/auth-db");
const S = "aucc2";
const t = (await prisma.tenant.findUnique({ where: { subdomain: S }, select: { id: true } }))!;
const setPlan = (p: string) => prisma.$transaction(async (tx) => { await tx.$executeRaw`SELECT set_config('app.tenant_id', ${t.id}, true)`; await tx.$executeRaw`SELECT set_config('app.demo_maintenance', 'true', true)`; await tx.$executeRaw`UPDATE "Tenant" SET plan = ${p}::"PlanTier" WHERE id = ${t.id}`; });
const info = async () => { const x = await prisma.tenant.findUnique({ where: { id: t.id }, select: { plan: true, staffSeatsUsed: true, staffSeatCap: true } }); return JSON.stringify(x); };
const owner = (await login(S, "demo@agrosphere.com"))!, fm = (await login(S, "finance@agrosphere.com"))!, adm = (await login(S, "admin@agrosphere.com"))!;
console.log("business:", await info());
for (const plan of ["startup", "standard"]) {
  if (process.env.SKIPGATES) {}
  await setPlan(plan); console.log(`--- ${plan}:`, await info());
  const gates: [string, string, string][] = [["GET", "/api/dashboard/discounts", "discounts"], ["GET", "/api/dashboard/bundles", "bundles"], ["GET", "/api/dashboard/agents", "agents"], ["GET", "/api/dashboard/audit", "audit"], ["GET", "/api/dashboard/ai/documents", "ai docs"], ["GET", "/api/dashboard/ai/settings", "ai settings"], ["GET", "/api/dashboard/ai/chat-logs", "chat logs"], ["PUT", "/api/dashboard/products/dm_aucc2_bprd_agr-ins-001/price-breaks", "price-breaks"], ["GET", "/api/dashboard/products/import", "import"], ["GET", "/api/dashboard/products/export", "export"], ["GET", "/api/dashboard/finance/overview", "finance"]];
  if (!process.env.SKIPGATES) for (const [m, p, n] of gates) { const r = await req(S, m, p, { cookie: owner, body: m === "PUT" ? { priceBreaks: [{ minQty: 5, price: 1 }] } : undefined }); console.log(`  ${n.padEnd(13)} ${r.status}`); }
  const f = (await req(S, "GET", "/api/dashboard/finance/overview?range=30d", { cookie: owner })).json; console.log("  topProducts:", f.topProducts === null ? "null (gated)" : "present");
  let r = await req(S, "POST", "/api/dashboard/orders/dm_aucc2_ord_02/refund", { cookie: fm, body: { mode: "full", requestId: "plan-fm-0001" } }); console.log("  FM refund:", r.status, r.text.slice(0, 100));
  r = await req(S, "POST", "/api/dashboard/orders/dm_aucc2_ord_02/refund", { cookie: owner, body: { mode: "full", requestId: "plan-ow-0001" } }); console.log("  Owner refund:", r.status, r.text.slice(0, 100));
  r = await req(S, "POST", "/api/dashboard/staff/invite", { cookie: adm, body: { email: "delivered+aucc2seat@resend.dev", roles: ["order_manager"] } }); console.log("  invite (N seats used vs cap):", r.status, r.text.slice(0, 110));
}
await setPlan("startup");
// pending invite accept at cap
const raw = "audit-c-seat-" + Date.now(), h = createHash("sha256").update(raw).digest("hex");
await withTenantContext(t.id, (tx) => tx.staffInvite.updateMany({ where: { tenantId: t.id, email: "delivered+aucc2seat@resend.dev", acceptedAt: null }, data: { token: h } })).catch(() => null);
const a = await req(S, "POST", "/api/dashboard/staff/accept-invite", { body: { token: raw, password: "Zx!Invite-Pass-2026" } }); console.log("accept pending invite while over cap:", a.status, a.text.slice(0, 110));
console.log("after:", await info());
await setPlan("business"); console.log("restored business:", await info());
await prisma.$disconnect();
