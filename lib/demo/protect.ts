import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Module 15.4: application-level half of the demo-tenant lock (the database trigger tenant_demo_protect is the backstop).
export const DEMO_PROTECTED_BODY = {
  error: "demo_tenant_protected",
  message: "The demo tenant is permanent: it cannot be deleted, suspended, re-planned or re-priced.",
  retryable: false,
} as const;

export function demoProtectedResponse(): NextResponse {
  return NextResponse.json(DEMO_PROTECTED_BODY, { status: 403 });
}

/** Returns a 403 response when `tenantId` is the demo tenant, otherwise null. */
export async function demoTenantGuard(tenantId: string): Promise<NextResponse | null> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { isDemo: true } });
  return t?.isDemo ? demoProtectedResponse() : null;
}
