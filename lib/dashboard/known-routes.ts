// Real HTTP 404 for unknown / missing-id dashboard URLs.
// Next commits the response status when the shell flushes. Every dashboard segment has a loading.tsx (a Suspense
// boundary), so a notFound() thrown from a page renders the in-shell not-found view with HTTP 200. The dashboard
// segment layout (app/(dashboard)/dashboard/layout.tsx) therefore decides BEFORE any boundary, using this list.
// tests/dashboard/dashboard-real-404.test.mts fails when this list and the folder tree under app/(dashboard)/dashboard drift.

/** Every URL pattern served by a page.tsx under app/(dashboard)/dashboard (catch-all excluded). "[id]" = one dynamic segment. */
export const KNOWN_DASHBOARD_ROUTES: readonly string[] = [
  "/dashboard", "/dashboard/403", "/dashboard/accept-invite", "/dashboard/account", "/dashboard/accept-terms", "/dashboard/_gallery", "/dashboard/agents", "/dashboard/agents/[id]/edit", "/dashboard/agents/new",
  "/dashboard/ai/chat-logs", "/dashboard/ai/diagnosis", "/dashboard/ai/diagnosis-log", "/dashboard/ai/diagnosis-rules", "/dashboard/ai/documents", "/dashboard/ai/settings",
  "/dashboard/analytics", "/dashboard/audit", "/dashboard/billing", "/dashboard/billing/stripe/return", "/dashboard/bundles", "/dashboard/bundles/[id]/edit", "/dashboard/bundles/new",
  "/dashboard/calculator-config", "/dashboard/case-studies", "/dashboard/case-studies/[id]/edit", "/dashboard/case-studies/new", "/dashboard/categories",
  "/dashboard/customers", "/dashboard/customers/[id]", "/dashboard/customers/export", "/dashboard/discounts", "/dashboard/dosage-calculator", "/dashboard/dosage-calculator/crops",
  "/dashboard/dosage-calculator/products", "/dashboard/dosage-calculator/severity", "/dashboard/finance", "/dashboard/invoices", "/dashboard/login", "/dashboard/mfa-required",
  "/dashboard/orders", "/dashboard/orders/[id]", "/dashboard/orders/export", "/dashboard/orders/new", "/dashboard/orders/returns", "/dashboard/pages", "/dashboard/products", "/dashboard/products/[id]/edit",
  "/dashboard/products/import", "/dashboard/products/new", "/dashboard/reviews", "/dashboard/settings", "/dashboard/settings/appearance", "/dashboard/settings/branding",
  "/dashboard/settings/content", "/dashboard/settings/pages", "/dashboard/settings/seo", "/dashboard/settings/support", "/dashboard/setup", "/dashboard/staff", "/dashboard/staff/[id]",
  "/dashboard/staff/invite", "/dashboard/subscribers", "/dashboard/support", "/dashboard/support-inbox", "/dashboard/support/[id]", "/dashboard/theme",
];

const compile = (p: string) => new RegExp("^" + p.split("/").map((seg) => (seg === "[id]" ? "[^/]+" : seg)).join("/") + "$"); // segments are plain [a-z0-9-] names
const COMPILED = KNOWN_DASHBOARD_ROUTES.map((p) => ({ pattern: p, re: compile(p) }));

/** The matched route pattern (static siblings win over [id], as in Next), or null when only the catch-all would serve it. */
export function matchDashboardRoute(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const statics = COMPILED.find((c) => !c.pattern.includes("[id]") && c.re.test(p));
  if (statics) return statics.pattern;
  return COMPILED.find((c) => c.re.test(p))?.pattern ?? null;
}

/** Roles whose own page guard lets them read the detail page (others keep their 403 redirect, never a 404 probe). */
export const DETAIL_READ_ROLES: Record<string, readonly string[]> = {
  "/dashboard/orders/[id]": ["order_manager", "tenant_owner", "tenant_admin", "finance_manager"],
  "/dashboard/customers/[id]": ["tenant_owner", "tenant_admin"],
  "/dashboard/products/[id]/edit": ["product_manager", "tenant_owner", "tenant_admin"],
  "/dashboard/bundles/[id]/edit": ["tenant_owner", "tenant_admin", "product_manager"],
  "/dashboard/case-studies/[id]/edit": ["content_manager", "tenant_owner", "tenant_admin"],
  "/dashboard/support/[id]": ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"],
};

/** The id segment of a matched [id] pattern. */
export function detailId(pathname: string): string | null {
  const m = pathname.replace(/\/+$/, "").split("/");
  if (!m[3]) return null;
  try { return decodeURIComponent(m[3]); } catch { return m[3]; }
}
