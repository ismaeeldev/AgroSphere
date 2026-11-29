import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { normalizeTimeZone } from "@/lib/tz";

/** The tenant's IANA timezone (falls back to "UTC" if unset/invalid). */
// Tenant has no RLS (it is the isolation root), so a plain single-statement read is one round trip (the transaction wrapper cost four). The
// id is always one already authorised by the caller's guard. React.cache dedupes the several calls one page render makes.
export const getTenantTimezone = cache(async (tenantId: string): Promise<string> => {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } });
  return normalizeTimeZone(t?.timezone);
});
