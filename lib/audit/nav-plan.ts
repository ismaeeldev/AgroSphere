import { cache } from "react";
import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Module 12.7 - the tenant's plan for plan-aware nav filtering (deduped per request via React cache; the
// sidebar and the mobile drawer both ask). Tenant has no RLS (it is the isolation root). null = unknown ->
// plan-gated nav entries stay hidden.
export const getTenantPlanForNav = cache(async (tenantId: string | null | undefined): Promise<PlanTier | undefined> => {
  if (!tenantId) return undefined;
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } });
    return t?.plan;
  } catch {
    return undefined;
  }
});
