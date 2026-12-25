import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { unpublishCustomPage } from "@/lib/cms/custom-pages";
import { fail, gate, ID_PARAM_RE, ok, pageError } from "@/lib/cms/custom-pages-route";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS as A } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17 / 17.13: POST unpublish. The page 404s for visitors and leaves nav and sitemap; content, drafts and history are untouched. Idempotent (already unpublished -> 200, no audit row).
async function post(req: NextRequest, ...rest: unknown[]) {
  const g = await gate(req, true);
  if (!g.ok) return g.response;
  const id = (await (rest[0] as { params: Promise<{ id: string }> }).params).id;
  if (!ID_PARAM_RE.test(id)) return fail(404, "not_found", "Page not found.");
  const res = await unpublishCustomPage(g.tenantId, id);
  if (!res.ok) return pageError(res);
  if (res.wasPublished) await writeTenantAudit(g.tenantId, g.actor, A.CUSTOM_PAGE_UNPUBLISHED, { type: "CustomPage", id }, { slug: res.page.slug });
  return ok({ page: res.page });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
