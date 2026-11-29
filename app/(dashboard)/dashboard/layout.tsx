import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cachedAuth as auth } from "@/lib/auth/tenant-auth";
import { withTenantContext } from "@/lib/auth-db";
import { getCustomer } from "@/lib/customers/queries";
import { DETAIL_READ_ROLES, detailId, matchDashboardRoute } from "@/lib/dashboard/known-routes";

// Real HTTP 404 for unknown dashboard URLs and for detail pages whose id does not exist in this tenant.
// This layout sits ABOVE every segment loading.tsx (Suspense boundary): a notFound() thrown here is decided before the
// shell flushes, so the status is 404. (Thrown from a page it would be 200 because the loading boundary commits first.)
// It only runs for a signed-in user whose role may read the page: unauthenticated stays 307 and forbidden stays 403
// (those redirects come from the parent layout / page guard), and nothing leaks about ids to those callers.
const STAFF = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"];

async function detailExists(pattern: string, tenantId: string, id: string): Promise<boolean> {
  try {
    if (pattern === "/dashboard/customers/[id]") return !!(await getCustomer(tenantId, id)); // customers only (a staff id is not a customer)
    return await withTenantContext(tenantId, async (tx) => {
      switch (pattern) {
        case "/dashboard/orders/[id]": return !!(await tx.order.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "/dashboard/products/[id]/edit": return !!(await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "/dashboard/bundles/[id]/edit": return !!(await tx.bundle.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "/dashboard/case-studies/[id]/edit": return !!(await tx.caseStudy.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "/dashboard/support/[id]": return !!(await tx.supportTicket.findFirst({ where: { id, tenantId }, select: { id: true } }));
        default: return true;
      }
    });
  } catch {
    return true; // a malformed id or a transient failure: let the page decide (never turn an outage into a 404)
  }
}

export default async function DashboardSegmentLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const h = await headers();
  const pathname = h.get("x-pathname") ?? "";
  const tenantId = h.get("x-tenant-id");
  if (!tenantId || !pathname.startsWith("/dashboard")) return children;
  const pattern = matchDashboardRoute(pathname);
  const needsCheck = pattern === null || pattern in DETAIL_READ_ROLES;
  if (!needsCheck) return children;
  const session = await auth();
  const roles: string[] = session?.user?.roles ?? [];
  if (!session?.user?.id || session.user.tenantId !== tenantId) return children;
  if (pattern === null) {
    if (roles.some((r) => STAFF.includes(r))) notFound();
    return children;
  }
  if (!roles.some((r) => DETAIL_READ_ROLES[pattern].includes(r))) return children;
  const id = detailId(pathname);
  if (id && !(await detailExists(pattern, tenantId, id))) notFound();
  return children;
}
