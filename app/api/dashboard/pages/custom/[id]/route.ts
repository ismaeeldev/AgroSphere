import { NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { deleteCustomPage, getCustomPage, updateCustomPage } from "@/lib/cms/custom-pages";
import { fail, gate, ID_PARAM_RE, ok, pageError, readJsonBody } from "@/lib/cms/custom-pages-route";
import { writeTenantAudit } from "@/lib/audit/write";
import { AUDIT_ACTIONS as A } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 17 / 17.13: GET one, PATCH (title, slug, showInNav, navLabel, navOrder, metaTitle, metaDescription, ogImage), DELETE (?confirm=1 when the page is the
// announcement link target or in the menu). A foreign or malformed id is 404 (RLS + tenantId filter). A slug change keeps the old address as a 90-day redirect.
type Ctx = { params: Promise<{ id: string }> };
const idOf = async (rest: unknown[]) => (await (rest[0] as Ctx).params).id;

async function get(req: NextRequest, ...rest: unknown[]) {
  const g = await gate(req, false);
  if (!g.ok) return g.response;
  const id = await idOf(rest);
  const page = ID_PARAM_RE.test(id) ? await getCustomPage(g.tenantId, id) : null;
  return page ? ok({ page }) : fail(404, "not_found", "Page not found.");
}

async function patch(req: NextRequest, ...rest: unknown[]) {
  const g = await gate(req, true);
  if (!g.ok) return g.response;
  const id = await idOf(rest);
  if (!ID_PARAM_RE.test(id)) return fail(404, "not_found", "Page not found.");
  const b = await readJsonBody(req);
  if (!b.ok) return b.response;
  const res = await updateCustomPage(g.tenantId, id, b.body);
  if (!res.ok) return pageError(res);
  if (res.renamed || res.slugChanged) {
    await writeTenantAudit(g.tenantId, g.actor, A.CUSTOM_PAGE_RENAMED, { type: "CustomPage", id }, { fromTitle: res.before.title, toTitle: res.page.title, fromSlug: res.before.slug, toSlug: res.page.slug });
  }
  return ok({ page: res.page });
}

async function del(req: NextRequest, ...rest: unknown[]) {
  const g = await gate(req, true);
  if (!g.ok) return g.response;
  const id = await idOf(rest);
  if (!ID_PARAM_RE.test(id)) return fail(404, "not_found", "Page not found.");
  const res = await deleteCustomPage(g.tenantId, id, { confirm: req.nextUrl.searchParams.get("confirm") === "1" });
  if (!res.ok) return pageError(res);
  await writeTenantAudit(g.tenantId, g.actor, A.CUSTOM_PAGE_DELETED, { type: "CustomPage", id }, { slug: res.slug, title: res.title, blocks: res.blocks });
  return ok({ deleted: true });
}

export const GET = withErrorHandling(get);
export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patch));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, del));
