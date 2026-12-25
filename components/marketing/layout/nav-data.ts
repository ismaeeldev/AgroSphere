import { BookOpen, Building2, CalendarCheck, Plug, CircleHelp, Gauge, Layers, Mail, ShieldCheck, Sparkles, Tags, type LucideIcon } from "lucide-react";

// Single source of truth for the marketing navbar, footer and breadcrumbs. Every href MUST be an existing app/(marketing) route
// (tests/marketing/marketing-shell-seo.test.mts enforces this), so a renamed or removed page fails CI instead of shipping a dead link.
export interface NavItem { href: string; label: string; description: string; icon: LucideIcon }
export interface NavGroup { id: string; label: string; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "product",
    label: "Product",
    items: [
      { href: "/features", label: "Features", description: "Storefront, inventory, dose calculator and AI diagnosis.", icon: Layers },
      { href: "/integrations", label: "Integrations", description: "The services AgroSphere is built on, and what each does.", icon: Plug },
      { href: "/security", label: "Security & trust", description: "How tenant data is isolated and protected.", icon: ShieldCheck },
      { href: "/changelog", label: "What's new", description: "What the platform does today, and what shipped.", icon: Sparkles },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    items: [
      { href: "/faq", label: "FAQ", description: "Straight answers about plans, payments and setup.", icon: CircleHelp },
      { href: "/status", label: "System status", description: "Live health of the platform.", icon: Gauge },
      { href: "/dpa", label: "Data processing", description: "The DPA and how we handle your data.", icon: BookOpen },
    ],
  },
  {
    id: "company",
    label: "Company",
    items: [
      { href: "/about", label: "About", description: "Who builds AgroSphere and why.", icon: Building2 },
      { href: "/demo", label: "Book a demo", description: "A walkthrough with the team.", icon: CalendarCheck },
      { href: "/contact", label: "Contact", description: "Talk to the team before you apply.", icon: Mail },
    ],
  },
];

// Top-level links that sit between the dropdowns.
export const NAV_DIRECT: { href: string; label: string; icon: LucideIcon }[] = [{ href: "/pricing", label: "Pricing", icon: Tags }];

// Desktop order: Product, Pricing, Resources, Company.
export const NAV_ORDER: ({ type: "group"; group: NavGroup } | { type: "link"; href: string; label: string })[] = [
  { type: "group", group: NAV_GROUPS[0] },
  { type: "link", href: NAV_DIRECT[0].href, label: NAV_DIRECT[0].label },
  { type: "group", group: NAV_GROUPS[1] },
  { type: "group", group: NAV_GROUPS[2] },
];

// The one real offer: applying for a storefront at /get-started (reviewed manually; plans are month to month, no free tier is advertised).
export const PRIMARY_CTA = { href: "/get-started", label: "Start your store" };

export const FOOTER_COLUMNS: { title: string; links: { href: string; label: string }[] }[] = [
  { title: "Product", links: [{ href: "/features", label: "Features" }, { href: "/pricing", label: "Pricing" }, { href: "/integrations", label: "Integrations" }, { href: "/security", label: "Security & trust" }, { href: "/get-started", label: "Start your store" }] },
  { title: "Resources", links: [{ href: "/faq", label: "FAQ" }, { href: "/changelog", label: "What's new" }, { href: "/status", label: "System status" }] },
  { title: "Company", links: [{ href: "/about", label: "About" }, { href: "/demo", label: "Book a demo" }, { href: "/contact", label: "Contact" }] },
  { title: "Legal", links: [{ href: "/terms", label: "Terms of service" }, { href: "/privacy", label: "Privacy policy" }, { href: "/report", label: "Report abuse" }, { href: "/dpa", label: "Data processing (DPA)" }] },
];

// Page names for BreadcrumbList structured data.
export const PAGE_NAMES: Record<string, string> = {
  "/features": "Features", "/pricing": "Pricing", "/faq": "FAQ", "/changelog": "What's new", "/about": "About", "/contact": "Contact", "/demo": "Book a demo", "/integrations": "Integrations",
  "/security": "Security & trust", "/status": "System status", "/privacy": "Privacy policy", "/terms": "Terms of service", "/report": "Report abuse", "/dpa": "Data processing agreement",
};

export function allShellHrefs(): string[] {
  const set = new Set<string>([PRIMARY_CTA.href, "/"]);
  for (const g of NAV_GROUPS) for (const i of g.items) set.add(i.href);
  for (const d of NAV_DIRECT) set.add(d.href);
  for (const c of FOOTER_COLUMNS) for (const l of c.links) set.add(l.href);
  return [...set];
}
