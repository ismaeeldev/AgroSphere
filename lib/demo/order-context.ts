import { prisma } from "@/lib/prisma";
import { withEmailTenant } from "./email-policy";

// Module 15.4: resolves the tenant of an order (same SECURITY DEFINER lookup 8.4 uses) and runs the sender inside that
// tenant's email context, so the central Resend patch can redirect demo-tenant mail. Lookup failure => send untouched
// (a real tenant must never be affected by a demo-specific lookup problem).
export function withOrderEmailContext<A extends { orderId: string }, R>(fn: (a: A) => Promise<R>): (a: A) => Promise<R> {
  return async (a: A) => {
    let tenantId: string | undefined;
    try {
      const rows = await prisma.$queryRaw<{ tenant_id: string }[]>`SELECT * FROM get_order_tenant_context(${a.orderId})`;
      tenantId = rows[0]?.tenant_id;
    } catch {
      tenantId = undefined;
    }
    return tenantId ? withEmailTenant(tenantId, () => fn(a)) : fn(a);
  };
}

/** Same idea keyed by a first-argument tenantId (stock-watch, cart recovery). */
export function withTenantEmailContext<A extends unknown[], R>(fn: (tenantId: string, ...a: A) => Promise<R>): (tenantId: string, ...a: A) => Promise<R> {
  return (tenantId, ...a) => withEmailTenant(tenantId, () => fn(tenantId, ...a));
}

/** Keyed by a params.subdomain (customer verification email). Lookup failure => untouched send. */
export function withSubdomainEmailContext<A extends { subdomain: string }, R>(fn: (a: A) => Promise<R>): (a: A) => Promise<R> {
  return async (a: A) => {
    let tenantId: string | undefined;
    try {
      tenantId = (await prisma.tenant.findUnique({ where: { subdomain: a.subdomain }, select: { id: true } }))?.id;
    } catch {
      tenantId = undefined;
    }
    return tenantId ? withEmailTenant(tenantId, () => fn(a)) : fn(a);
  };
}
