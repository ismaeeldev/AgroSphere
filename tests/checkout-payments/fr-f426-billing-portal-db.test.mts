// F-426 (real Neon, THROWAWAY tenant, purged; Stripe faked): the portal URL comes from the tenant's own Stripe customer; none without a customer; the route is owner-only and linked.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const R = await import("../helpers/r12i.mts");
const { createBillingPortalUrl } = await import("../../lib/billing/portal");
const made: string[] = [];
after(async () => { for (const id of made) await R.purgeTenant(id); await prisma.$disconnect(); });
describe("F-426 billing portal", () => {
  it("uses the tenant's customer and return url; null without a customer", async () => {
    const sub = `f426-${Date.now().toString(36)}`;
    const id = await R.createTenant(sub, "startup", "F426");
    made.push(id);
    const calls: { customer: string; return_url: string }[] = [];
    const fake = { billingPortal: { sessions: { create: async (p: { customer: string; return_url: string }) => { calls.push(p); return { url: "https://billing.stripe.test/session/x" }; } } } } as never;
    assert.equal(await createBillingPortalUrl(id, "https://x.test/dashboard/billing", fake), null, "no customer yet");
    await prisma.tenant.update({ where: { id }, data: { stripeCustomerId: "cus_f426" } });
    assert.equal(await createBillingPortalUrl(id, "https://x.test/dashboard/billing", fake), "https://billing.stripe.test/session/x");
    assert.deepEqual(calls, [{ customer: "cus_f426", return_url: "https://x.test/dashboard/billing" }]);
  });
  it("route and link", () => {
    const r = readFileSync(new URL("../../app/api/dashboard/billing/portal/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes('["tenant_owner"]') && r.includes("ratelimit:stripe-portal") && r.includes("isImpersonation"));
    assert.ok(readFileSync(new URL("../../app/(dashboard)/dashboard/billing/page.tsx", import.meta.url), "utf8").includes("/api/dashboard/billing/portal"));
  });
});
