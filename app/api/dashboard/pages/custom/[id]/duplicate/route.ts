import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { duplicateCustomPage } from "@/lib/cms/custom-pages";
import { fail, gate, ID_PARAM_RE, ok, pageError } from "@/lib/cms/custom-pages-route";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS as A } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17 / 17.13: POST duplicate -> 201 {id, pageKey, page}. The copy is an unpublished draft with fresh block keys; the plan limit applies (403 plan_limit).
async function post(req: NextRequest, ...rest: unknown[]) {
  const g = await gate(req, true);
  if (!g.ok) return g.response;
  const id = (await (rest[0] as { params: Promise<{ id: string }> }).params).id;
  if (!ID_PARAM_RE.test(id)) return fail(404, "not_found", "Page not found.");
  const res = await duplicateCustomPage(g.tenantId, id);
  if (!res.ok) return pageError(res);
  await writeTenantAudit(g.tenantId, g.actor, A.CUSTOM_PAGE_CREATED, { type: "CustomPage", id: res.page.id }, { slug: res.page.slug, duplicateOf: id });
  return ok({ id: res.page.id, pageKey: res.page.pageKey, page: res.page }, 201);
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
