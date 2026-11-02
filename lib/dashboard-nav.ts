import type { Role } from "@prisma/client";

// Module 6.1 — pure, independently-unit-testable role-union nav logic. Deliberately NOT inlined
// into DashboardSidebar's JSX, per this module's Master Prompt step 2, so Master Testing Prompt
// item 5 can exercise every role combination directly without rendering the component tree.

export type NavSectionKey =
  | "home"
  | "products"
  | "categories"
  | "orders"
  | "finance"
  | "discounts"
  | "field-officers"
  | "case-studies"
  | "dosage-calculator"
  | "customers"
  | "storefront-cms"
  | "ai-diagnosis"
  | "ai-chatbot"
  | "ai-documents"
  | "ai-chat-logs"
  | "staff"
  | "settings"
  | "billing";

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
  finance: { key: "finance", label: "Finance", href: "/dashboard/finance" },
  discounts: { key: "discounts", label: "Discounts & Coupons", href: "/dashboard/discounts" },
  "field-officers": { key: "field-officers", label: "Field Officers", href: "/dashboard/agents" },
  "case-studies": { key: "case-studies", label: "Case Studies", href: "/dashboard/case-studies" },
  "dosage-calculator": { key: "dosage-calculator", label: "Dosage Calculator", href: "/dashboard/dosage-calculator" },
  customers: { key: "customers", label: "Customers", href: "/dashboard/customers" },
  "storefront-cms": { key: "storefront-cms", label: "Storefront CMS", href: "/dashboard/settings/branding" },
  "ai-diagnosis": { key: "ai-diagnosis", label: "Image Diagnosis", href: "/dashboard/ai/diagnosis" },
  "ai-chatbot": { key: "ai-chatbot", label: "AI Chatbot", href: "/dashboard/ai/settings" },
  "ai-documents": { key: "ai-documents", label: "AI Documents", href: "/dashboard/ai/documents" },
  "ai-chat-logs": { key: "ai-chat-logs", label: "Chat Logs", href: "/dashboard/ai/chat-logs" },
  staff: { key: "staff", label: "Staff", href: "/dashboard/staff" },
  settings: { key: "settings", label: "Settings", href: "/dashboard/settings" },
  billing: { key: "billing", label: "Billing", href: "/dashboard/billing" },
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
    "finance",
    "discounts",
    "field-officers",
    "case-studies",
    "dosage-calculator",
    "customers",
    "storefront-cms",
    "ai-diagnosis",
    "ai-chatbot",
    "ai-documents",
    "ai-chat-logs",
    "staff",
    "settings",
    "billing",
  ],
  tenant_admin: [
    "home",
    "products",
    "categories",
    "orders",
    "finance",
    "discounts",
    "field-officers",
    "case-studies",
    "dosage-calculator",
    "customers",
    "storefront-cms",
    "ai-diagnosis",
    "ai-chatbot",
    "ai-documents",
    "ai-chat-logs",
    "staff",
    "settings",
    // deliberately no "billing" — tenant_admin gets everything except Billing/Stripe settings
    // and ownership transfer, per SRS 3.1.1's role table.
  ],
  order_manager: ["home", "orders", "discounts"],
  finance_manager: ["home", "finance"],
  product_manager: ["home", "products", "categories", "dosage-calculator", "field-officers"],
  content_manager: ["home", "storefront-cms", "case-studies"],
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
export function getVisibleNavSections(roles: Role[]): NavSection[] {
  const visibleKeys = new Set<NavSectionKey>();
  for (const role of roles) {
    for (const key of ROLE_SECTIONS[role] ?? []) {
      visibleKeys.add(key);
    }
  }
  return Object.values(ALL_SECTIONS).filter((section) => visibleKeys.has(section.key));
}
