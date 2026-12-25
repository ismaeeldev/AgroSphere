"use client";

import { usePathname } from "next/navigation";
import { Breadcrumbs, type BreadcrumbEntry } from "@/components/ui/breadcrumb";
import type { NavSection } from "@/lib/dashboard-nav";

// Breadcrumb derived from the pathname. The label map is built from the role-visible nav sections
// (lib/dashboard-nav.ts), so it never names a page the role cannot open. A raw URL segment is NEVER rendered:
// known segments map to labels, ids become "<Parent> detail", anything else is a neutral "Page not found".
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const EXTRA: Record<string, string> = {
  account: "Account", setup: "Setup guide", ai: "AI", new: "New", edit: "Edit", import: "Import", export: "Export", invite: "Invite",
  appearance: "Appearance", branding: "Branding", content: "Content", pages: "Pages", seo: "SEO", support: "Support", crops: "Crops",
  products: "Products", severity: "Severity", "chat-logs": "Chat logs", diagnosis: "Image diagnosis", "diagnosis-log": "Diagnosis log",
  "diagnosis-rules": "Diagnosis rules", documents: "Documents", settings: "Settings", stripe: "Stripe", return: "Return", returns: "Returns",
  "calculator-config": "Calculator settings", theme: "Theme",
};
// Top-level route segments that exist (known sub-segments are the EXTRA keys).
const TOP = new Set(["account", "mfa-required", "agents", "ai", "analytics", "audit", "billing", "bundles", "_gallery", "calculator-config", "case-studies", "categories", "customers", "discounts", "dosage-calculator", "editor", "finance", "invoices", "orders", "pages", "products", "reviews", "settings", "setup", "staff", "support", "support-inbox", "subscribers", "theme"]);
const TOP_LABEL: Record<string, string> = { editor: "Live Editor", _gallery: "UI gallery", "mfa-required": "Two-step verification", agents: "Field Officers", "support-inbox": "Customer Messages", subscribers: "Subscribers", "case-studies": "Case Studies", "dosage-calculator": "Dosage Calculator", categories: "Categories", customers: "Customers", discounts: "Discounts", finance: "Finance", invoices: "Invoices", orders: "Orders", reviews: "Reviews", staff: "Staff", analytics: "Analytics", audit: "Audit Log", billing: "Billing", bundles: "Bundles" };
const ID_PARENTS = new Set(["agents", "bundles", "case-studies", "customers", "orders", "products", "staff", "support"]);
export const NOT_FOUND_CRUMB = "Page not found";
// Route -> crumb label. Pages whose heading differs from the nav label (the settings sub-pages sit under the "Storefront CMS" nav
// entry, whose href is settings/branding) use their own page title so the topbar crumb and the <h1> agree.
const ROUTE_LABEL: Record<string, string> = {
  "/dashboard/settings/branding": "Brand and theme",
  "/dashboard/settings/content": "Page content",
  "/dashboard/settings/support": "Store and support",
  "/dashboard/settings/seo": "Search and sharing",
  "/dashboard/settings/appearance": "Dashboard appearance",
  "/dashboard/settings/pages": "Page visibility",
};
// An id segment under these parents: [view label, edit label, new label]. The id itself is never echoed, except a short
// order reference (the last 6 characters of a validated id).
const ENTITY: Record<string, { view: (id: string) => string; edit: string; create: string }> = {
  products: { view: () => "Product", edit: "Edit product", create: "New product" },
  orders: { view: (id) => `Order ${id.slice(-6).toUpperCase()}`, edit: "Edit order", create: "New order" },
  customers: { view: () => "Customer", edit: "Edit customer", create: "New customer" },
  staff: { view: () => "Staff member", edit: "Edit staff member", create: "Invite staff" },
  agents: { view: () => "Field officer", edit: "Edit field officer", create: "New field officer" },
  bundles: { view: () => "Bundle", edit: "Edit bundle", create: "New bundle" },
  "case-studies": { view: () => "Case study", edit: "Edit case study", create: "New case study" },
  support: { view: () => "Ticket", edit: "Ticket", create: "New ticket" },
};

export function buildDashboardCrumbs(pathname: string, sections: NavSection[]): BreadcrumbEntry[] {
  const crumbs: BreadcrumbEntry[] = [{ label: "Dashboard", href: "/dashboard" }];
  if (!pathname.startsWith("/dashboard/")) return crumbs;
  const labelByHref = new Map(sections.map((s) => [s.href, s.label]));
  const segs = pathname.split("/").filter(Boolean).slice(1);
  let href = "/dashboard";
  let parent = "";
  let parentSeg = "";
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    href += `/${seg}`;
    const known = i === 0 ? TOP.has(seg) : Object.prototype.hasOwnProperty.call(EXTRA, seg);
    if (!known) {
      if (i > 0 && ID_PARENTS.has(parentSeg) && SAFE_ID.test(seg)) {
        const ent = ENTITY[parentSeg];
        const editing = segs[i + 1] === "edit";
        crumbs.push({ label: ent ? (editing ? ent.edit : ent.view(seg)) : parent ? `${parent} detail` : "Details" });
        if (editing) i++;
        parentSeg = "";
        continue;
      }
      crumbs.push({ label: NOT_FOUND_CRUMB });
      break;
    }
    if (i > 0 && seg === "new" && ENTITY[parentSeg]) {
      crumbs.push({ label: ENTITY[parentSeg].create });
      parentSeg = "";
      continue;
    }
    if (i > 0 && seg === "invite" && parentSeg === "staff") {
      crumbs.push({ label: ENTITY.staff.create });
      parentSeg = "";
      continue;
    }
    const label = ROUTE_LABEL[href] ?? labelByHref.get(href) ?? (i === 0 ? TOP_LABEL[seg] : undefined) ?? EXTRA[seg] ?? (seg.charAt(0).toUpperCase() + seg.slice(1));
    parent = label;
    parentSeg = seg;
    // /dashboard/ai is a grouping segment with no page of its own (it would 404): render it as plain text.
    crumbs.push(href === "/dashboard/ai" ? { label } : { label, href });
  }
  // The last crumb is the current page; drop its link.
  const last = crumbs[crumbs.length - 1];
  crumbs[crumbs.length - 1] = { label: last.label };
  return crumbs;
}

export function DashboardBreadcrumb({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname() ?? "";
  const crumbs = buildDashboardCrumbs(pathname, sections);
  return <Breadcrumbs items={crumbs} className="hidden min-w-0 md:block" />;
}
