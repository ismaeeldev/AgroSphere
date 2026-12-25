import {
  Inbox,
  MailCheck,
  LifeBuoy,
  LayoutDashboard,
  MessageSquare,
  Package,
  FolderTree,
  ShoppingCart,
  Wallet,
  Receipt,
  Tag,
  Users,
  BookOpen,
  Calculator,
  Contact,
  LayoutTemplate,
  Sparkles,
  FileText,
  ScrollText,
  UserCog,
  History,
  Settings,
  CreditCard,
  Boxes,
  Star,
  BarChart3,
  PenLine,
  type LucideIcon,
} from "lucide-react";
import type { NavSectionKey } from "@/lib/dashboard-nav";

// Single icon map for the Dashboard nav, imported ONLY by the client nav components
// (DashboardSidebarNav, DashboardMobileNav) — component references can't cross the
// Server->Client boundary as props, so the server-rendered sidebar passes plain NavSection data
// and the client side resolves icons from here. Replaces the two hand-synced copies that
// previously lived in DashboardSidebar.tsx and DashboardMobileNav.tsx.
export const NAV_ICONS: Record<NavSectionKey, LucideIcon> = {
  home: LayoutDashboard,
  bundles: Boxes,
  products: Package,
  categories: FolderTree,
  orders: ShoppingCart,
  invoices: Receipt,
  finance: Wallet,
  analytics: BarChart3,
  discounts: Tag,
  "field-officers": Users,
  "case-studies": BookOpen,
  "dosage-calculator": Calculator,
  customers: Contact,
  reviews: Star,
  "storefront-cms": LayoutTemplate,
  "live-editor": PenLine,
  "ai-diagnosis": Sparkles,
  "ai-chatbot": MessageSquare,
  "ai-documents": FileText,
  "ai-chat-logs": ScrollText,
  staff: UserCog,
  audit: History,
  settings: Settings,
  billing: CreditCard,
  support: LifeBuoy,
  "support-inbox": Inbox,
  subscribers: MailCheck,
};

// Active-state match. Must be computed CLIENT-side from usePathname(): the (dashboard) layout —
// and the sidebar/topbar it renders — is NOT re-rendered on a client-side navigation between
// /dashboard/* pages (App Router preserves layouts), so a server-read x-pathname header froze the
// highlight on whichever page was loaded first (confirmed live in the 6.1 final audit: clicking
// "Staff" left "Dashboard Home" highlighted).
// Visual grouping only (presentation): role/plan filtering still happens in lib/dashboard-nav.
// Unknown/new keys fall into "More" so a nav item can never vanish for lack of a group.
const NAV_GROUPS: { label: string; keys: NavSectionKey[] }[] = [
  { label: "Overview", keys: ["home"] },
  { label: "Commerce", keys: ["products", "categories", "orders", "invoices", "bundles", "discounts", "customers", "support-inbox"] },
  { label: "Marketing", keys: ["subscribers"] },
  { label: "Insights", keys: ["finance", "analytics"] },
  { label: "Field & content", keys: ["field-officers", "case-studies", "dosage-calculator", "storefront-cms", "live-editor"] },
  { label: "AI tools", keys: ["ai-diagnosis", "ai-chatbot", "ai-documents", "ai-chat-logs"] },
  { label: "Workspace", keys: ["staff", "audit", "settings", "billing", "support"] },
];

export function groupNavSections<T extends { key: NavSectionKey }>(sections: T[]): { label: string; items: T[] }[] {
  const used = new Set<string>();
  const out = NAV_GROUPS.map((g) => {
    const items = g.keys.map((k) => sections.find((s) => s.key === k)).filter((s): s is T => !!s);
    items.forEach((i) => used.add(i.key));
    return { label: g.label, items };
  }).filter((g) => g.items.length > 0);
  const rest = sections.filter((s) => !used.has(s.key));
  if (rest.length) out.push({ label: "More", items: rest });
  return out;
}

export function isNavSectionActive(href: string, pathname: string): boolean {
  return href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(`${href}/`);
}
