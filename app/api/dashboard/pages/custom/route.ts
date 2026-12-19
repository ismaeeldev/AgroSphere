import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { createCustomPage, listCustomPages } from "@/lib/cms/custom-pages";
import { isCustomTemplate } from "@/lib/cms/custom-pages-shared";
import { fail, gate, ok, pageError, readJsonBody } from "@/lib/cms/custom-pages-route";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS as A } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17 / 17.13 (17.17 s5): GET list / POST create a custom page. Guard owner|admin|content_manager, 30/min/user, Origin required on POST.
// POST {title, slug, template?: blank|about|delivery|faq|contact|offer} -> 201 {id, pageKey, page}. 400 validation|slug_invalid|slug_reserved, 403 plan_limit, 409 slug_taken.
async function get(req: NextRequest) {
  const g = await gate(req, false);
  if (!g.ok) return g.response;
  const { pages, cap } = await listCustomPages(g.tenantId);
  return ok({ pages, limit: cap, used: pages.length });
}

async function post(req: NextRequest) {
  const g = await gate(req, true);
  if (!g.ok) return g.response;
  const b = await readJsonBody(req);
  if (!b.ok) return b.response;
  if (b.body.template !== undefined && !isCustomTemplate(b.body.template)) return fail(400, "validation", "Unknown template.", { fields: { template: "Pick one of the starter templates." } });
  const res = await createCustomPage({ tenantId: g.tenantId, userId: g.userId, title: b.body.title, slug: b.body.slug, template: b.body.template as never });
  if (!res.ok) return pageError(res);
  await writeTenantAudit(g.tenantId, g.actor, A.CUSTOM_PAGE_CREATED, { type: "CustomPage", id: res.page.id }, { slug: res.page.slug, template: (b.body.template as string | undefined) ?? "blank" });
  return ok({ id: res.page.id, pageKey: res.page.pageKey, page: res.page }, 201);
}

export const GET = withErrorHandling(get);
export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, post));
