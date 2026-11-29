import { prisma } from "@/lib/prisma";

// F-109 / F-712: a reviewer should see, without leaving the application, whether the same registration number or owner email has applied before (rejected,
// withdrawn, on a finished trial...). It is a hint only: nothing is blocked. Tenant has no RLS, so this is a plain read; no personal data beyond what the
// reviewer already sees on the earlier application.
export const normRegistration = (v: string | null | undefined): string => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const normEmail = (v: string | null | undefined): string => (v ?? "").trim().toLowerCase();

export interface RelatedApplication {
  id: string; name: string; subdomain: string; status: string; plan: string; createdAt: Date; rejectionReason: string | null; trialEndsAt: Date | null;
  matchedOn: ("registration number" | "owner email")[];
}

/** Pure matcher so the rules are testable without a database. */
export function matchRelated(self: { registration: string; email: string }, other: { registration: string; email: string }): RelatedApplication["matchedOn"] {
  const m: RelatedApplication["matchedOn"] = [];
  if (self.registration.length >= 4 && self.registration === other.registration) m.push("registration number");
  if (self.email !== "" && self.email === other.email) m.push("owner email");
  return m;
}

export async function findRelatedApplications(tenantId: string, limit = 10): Promise<RelatedApplication[]> {
  const me = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { businessRegistrationNumber: true, ownerEmail: true } });
  if (!me) return [];
  const self = { registration: normRegistration(me.businessRegistrationNumber), email: normEmail(me.ownerEmail) };
  if (!self.email && self.registration.length < 4) return [];
  // Registration numbers are stored as typed ("REG-123" vs "reg 123"), so the database compares the NORMALISED form (letters and digits only, upper case).
  const ids = await prisma.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "Tenant" t
    WHERE t."id" <> ${tenantId} AND t."hardDeletedAt" IS NULL AND t."isDemo" = false
      AND ( (${self.email} <> '' AND lower(t."ownerEmail") = ${self.email})
         OR (length(${self.registration}) >= 4 AND upper(regexp_replace(coalesce(t."businessRegistrationNumber", ''), '[^A-Za-z0-9]', '', 'g')) = ${self.registration}) )
    ORDER BY t."createdAt" DESC LIMIT 100`;
  if (ids.length === 0) return [];
  const rows = await prisma.tenant.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, subdomain: true, status: true, plan: true, createdAt: true, rejectionReason: true, trialEndsAt: true, businessRegistrationNumber: true, ownerEmail: true },
  });
  const out: RelatedApplication[] = [];
  for (const r of rows) {
    const matchedOn = matchRelated(self, { registration: normRegistration(r.businessRegistrationNumber), email: normEmail(r.ownerEmail) });
    if (matchedOn.length > 0) out.push({ id: r.id, name: r.name, subdomain: r.subdomain, status: r.status, plan: r.plan, createdAt: r.createdAt, rejectionReason: r.rejectionReason, trialEndsAt: r.trialEndsAt, matchedOn });
    if (out.length >= limit) break;
  }
  return out;
}
