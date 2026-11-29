import { NextRequest, NextResponse } from "next/server";
import { withTenantContext } from "@/lib/auth-db";
import { agentApiError, guardAgentsRoute } from "@/lib/agents/route-guard";
import { escapeLike, phoneDigitsForSearch, type OfficerSearchResultDTO } from "@/lib/agents/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// GET ?q= — fuzzy search over the WHOLE platform-level Officer table (not just officers this
// tenant already lists: the point is to find a person another tenant created, so a duplicate
// identity isn't made). Officer is read-all under RLS; the LEFT JOIN is tenant-scoped only to
// flag "you already list this person". ILIKE is sufficient at MVP scale (no search index).
// Returns identity fields only — no phone/whatsapp of an officer this tenant doesn't list.
async function GETImpl(req: NextRequest) {
  const guard = await guardAgentsRoute(req);
  if (!guard.ok) return guard.response;
  const { tenantId } = guard;

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return agentApiError(400, "validation_error", "Type at least 2 characters to search.");

  const like = `%${escapeLike(q)}%`;
  const digits = phoneDigitsForSearch(q);
  const phoneLike = digits ? `%${digits}%` : null;

  const rows = await withTenantContext(tenantId, (tx) =>
    tx.$queryRaw<
      { id: string; name: string; image: string | null; experience: string | null; specializations: string[]; alreadyListed: boolean }[]
    >`
      SELECT o.id, o.name, o.image, o.experience, o.specializations, (l.id IS NOT NULL) AS "alreadyListed"
      FROM "Officer" o
      LEFT JOIN "OfficerTenantListing" l ON l."officerId" = o.id AND l."tenantId" = ${tenantId}
      WHERE o.name ILIKE ${like}
         OR (${phoneLike}::text IS NOT NULL AND regexp_replace(o.phone, '[^0-9]', '', 'g') LIKE ${phoneLike}::text)
      ORDER BY (lower(o.name) = lower(${q})) DESC, o.name ASC
      LIMIT 8
    `
  );

  const results: OfficerSearchResultDTO[] = rows;
  return NextResponse.json({ results });
}

export const GET = withErrorHandling(GETImpl);
