import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { publishCustomPage } from "@/lib/cms/custom-pages";
import { fail, gate, ID_PARAM_RE, ok } from "@/lib/cms/custom-pages-route";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS as A } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";
import { Prisma } from "@prisma/client";

// Module 17 / 17.13: POST publish (REQUIRED Idempotency-Key). Publishes the page's blocks through publishPage (revision + validation + replay row), then marks the page published.
// 409 stale_edit|layout_conflict, 422 hard_failure. A replay with the same key re-applies nothing and writes no second audit row.
const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
async function post(req: NextRequest, ...rest: unknown[]) {
  const g = await gate(req, true);
  if (!g.ok) return g.response;
  const id = (await (rest[0] as { params: Promise<{ id: string }> }).params).id;
  if (!ID_PARAM_RE.test(id)) return fail(404, "not_found", "Page not found.");
  const key = req.headers.get("idempotency-key");
  if (!key || !KEY_RE.test(key)) return fail(400, "validation", "An Idempotency-Key header (8-64 letters, digits, - or _) is required.");
  let res: Awaited<ReturnType<typeof publishCustomPage>>;
  try {
    res = await publishCustomPage(g.tenantId, g.userId, id, key);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail(409, "idempotency_conflict", "A request with this Idempotency-Key is already being processed.");
    throw e;
  }
  if (!res.ok) return fail(res.status, res.code, res.message, res.fields ? { fields: res.fields } : {});
  if (!res.replayed) await writeTenantAudit(g.tenantId, g.actor, A.CUSTOM_PAGE_PUBLISHED, { type: "CustomPage", id }, { slug: res.page.slug, changes: res.changes });
  return ok({ page: res.page, revisionId: res.revisionId, changes: res.changes, ...(res.replayed ? { replayed: true } : {}) });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
