import type { PlanTier, Role } from "@prisma/client";
import { EDITOR_ACCESS_ROLES } from "@/lib/editor/access";

// Module 6.1 — pure, independently-unit-testable role-union nav logic. Deliberately NOT inlined
// into DashboardSidebar's JSX, per this module's Master Prompt step 2, so Master Testing Prompt
// item 5 can exercise every role combination directly without rendering the component tree.

export type NavSectionKey =
  | "home"
  | "products"
  | "categories"
  | "orders"
  | "invoices"
  | "finance"
  | "analytics"
  | "discounts"
  | "bundles"
  | "field-officers"
  | "case-studies"
  | "dosage-calculator"
  | "customers"
  | "reviews"
  | "storefront-cms"
  | "live-editor"
  | "ai-diagnosis"
  | "ai-chatbot"
  | "ai-documents"
  | "ai-chat-logs"
  | "staff"
  | "audit"
  | "settings"
  | "billing"
  | "support"
  | "support-inbox"
  | "subscribers";

export interface NavSection {
  key: NavSectionKey;
  label: string;
  href: string;
}

const ALL_SECTIONS: Record<NavSectionKey, NavSection> = {
  home: { key: "home", label: "Dashboard Home", href: "/dashboard" },
  products: { key: "products", label: "Products", href: "/dashboard/products" },
  categories: { key: "categories", label: "Categories", href: "/dashboard/categories" },
  orders: { key: "orders", label: "Orders", href: "/dashboard/orders" },
  invoices: { key: "invoices", label: "Invoices", href: "/dashboard/invoices" },
  finance: { key: "finance", label: "Finance", href: "/dashboard/finance" },
  analytics: { key: "analytics", label: "Analytics", href: "/dashboard/analytics" },
  discounts: { key: "discounts", label: "Discounts & Coupons", href: "/dashboard/discounts" },
  bundles: { key: "bundles", label: "Bundles", href: "/dashboard/bundles" },
  "field-officers": { key: "field-officers", label: "Field Officers", href: "/dashboard/agents" },
  "case-studies": { key: "case-studies", label: "Case Studies", href: "/dashboard/case-studies" },
  "dosage-calculator": { key: "dosage-calculator", label: "Dosage Calculator", href: "/dashboard/dosage-calculator" },
  customers: { key: "customers", label: "Customers", href: "/dashboard/customers" },
  reviews: { key: "reviews", label: "Reviews", href: "/dashboard/reviews" },
  "storefront-cms": { key: "storefront-cms", label: "Storefront CMS", href: "/dashboard/settings/branding" },
  // Module 17 E1: dedicated Live Editor entry. Role gate = EDITOR_ACCESS_ROLES; shown only when the caller says the editor is available for the tenant.
  "live-editor": { key: "live-editor", label: "Live Editor", href: "/dashboard/editor" },
  "ai-diagnosis": { key: "ai-diagnosis", label: "Image Diagnosis", href: "/dashboard/ai/diagnosis" },
  "ai-chatbot": { key: "ai-chatbot", label: "AI Chatbot", href: "/dashboard/ai/settings" },
  "ai-documents": { key: "ai-documents", label: "AI Documents", href: "/dashboard/ai/documents" },
  "ai-chat-logs": { key: "ai-chat-logs", label: "Chat Logs", href: "/dashboard/ai/chat-logs" },
  staff: { key: "staff", label: "Staff", href: "/dashboard/staff" },
  audit: { key: "audit", label: "Audit Log", href: "/dashboard/audit" },
  settings: { key: "settings", label: "Settings", href: "/dashboard/settings" },
  billing: { key: "billing", label: "Billing", href: "/dashboard/billing" },
  "support-inbox": { key: "support-inbox", label: "Customer Messages", href: "/dashboard/support-inbox" },
  subscribers: { key: "subscribers", label: "Subscribers", href: "/dashboard/subscribers" },
  support: { key: "support", label: "Contact AgroSphere", href: "/dashboard/support" },
};

// Per SRS 3.1.1's role table — "home"/"settings" are shared surfaces every role needs regardless
// of feature permissions (the Master Prompt's explicit warning against "tightening" this). Every
// OTHER key below is feature-scoped.
const ROLE_SECTIONS: Record<Role, NavSectionKey[]> = {
  tenant_owner: [
    "home",
    "products",
    "categories",
    "orders",
    "invoices",
    "finance",
    "analytics",
    "discounts",
    "bundles",
    "field-officers",
    "case-studies",
    "dosage-calculator",
    "customers",
    "reviews",
    "storefront-cms",
    "ai-diagnosis",
    "ai-chatbot",
    "ai-documents",
    "ai-chat-logs",
    "staff",
    "audit",
    "settings",
    "billing",
    "support-inbox",
    "subscribers",
    "support",
  ],
  tenant_admin: [
    "home",
    "products",
    "categories",
    "orders",
    "invoices",
    "finance",
    "analytics",
    "discounts",
    "bundles",
    "field-officers",
    "case-studies",
    "dosage-calculator",
    "customers",
    "reviews",
    "storefront-cms",
    "ai-diagnosis",
    "ai-chatbot",
    "ai-documents",
    "ai-chat-logs",
    "staff",
    "audit",
    "settings",
    "support-inbox",
    "subscribers",
    "support",
    // deliberately no "billing" — tenant_admin gets everything except Billing/Stripe settings
    // and ownership transfer, per SRS 3.1.1's role table.
  ],
  order_manager: ["home", "orders", "invoices", "discounts", "support-inbox", "support"],
  finance_manager: ["home", "finance", "invoices", "support"],
  product_manager: ["home", "products", "categories", "bundles", "dosage-calculator", "reviews", "support"],
  content_manager: ["home", "storefront-cms", "case-studies", "support"],
  // Platform-tier roles never reach the Dashboard shell at all (guardDashboardRoute's allowedRoles
  // never includes these) — listed here only so this Record is exhaustive over every Role value,
  // with no sections, since getVisibleNavSections should never be called with these in practice.
  platform_owner: [],
  platform_staff: [],
  field_officer: [],
  customer: [],
};

/**
 * Nav visibility is the UNION of all roles a user holds — a staff member with both
 * order_manager and product_manager sees both sets of nav items, not just one. A section absent
 * from every held role is omitted entirely (not disabled), per this module's UI Reference.
 * Order is stable (ALL_SECTIONS' declaration order), de-duplicated across overlapping roles.
 */
// Sections that need a minimum plan (Module 12.7). Silently OMITTED below it, or when the plan is unknown.
export const NAV_MIN_PLAN: Partial<Record<NavSectionKey, PlanTier>> = { audit: "standard", analytics: "business", bundles: "standard" };
const NAV_PLAN_RANK: Record<PlanTier, number> = { startup: 0, standard: 1, business: 2 };

export interface NavOptions {
  /** Result of liveEditorAvailableForTenant(), computed once server-side. Absent/false hides "live-editor" (never a dead link). */
  liveEditorAvailable?: boolean;
}

export function getVisibleNavSections(roles: Role[], plan?: PlanTier, opts: NavOptions = {}): NavSection[] {
  const visibleKeys = new Set<NavSectionKey>();
  for (const role of roles) {
    for (const key of ROLE_SECTIONS[role] ?? []) {
      visibleKeys.add(key);
    }
    if (opts.liveEditorAvailable === true && EDITOR_ACCESS_ROLES.includes(role)) visibleKeys.add("live-editor");
  }
  return Object.values(ALL_SECTIONS).filter((section) => {
    if (!visibleKeys.has(section.key)) return false;
    const min = NAV_MIN_PLAN[section.key];
    return !min || (plan !== undefined && NAV_PLAN_RANK[plan] >= NAV_PLAN_RANK[min]);
  });
}
