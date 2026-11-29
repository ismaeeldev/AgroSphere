import { cache } from "react";
import { prisma } from "../prisma";

// One tenant row read per request for the suspended/deleted guards (each used to issue its own query: one round trip each on a remote
// database). Outside a React render this calls through, so route handlers behave as before.
export const getTenantGuardRow = cache(async (tenantId: string) =>
  prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true, deletedAt: true } }),
);
