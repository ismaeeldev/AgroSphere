import {
  LayoutDashboard,
  MessageSquare,
  Package,
  FolderTree,
  ShoppingCart,
  Wallet,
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
  Settings,
  CreditCard,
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
  products: Package,
  categories: FolderTree,
  orders: ShoppingCart,
  finance: Wallet,
  discounts: Tag,
  "field-officers": Users,
  "case-studies": BookOpen,
  "dosage-calculator": Calculator,
  customers: Contact,
  "storefront-cms": LayoutTemplate,
  "ai-diagnosis": Sparkles,
  "ai-chatbot": MessageSquare,
  "ai-documents": FileText,
  "ai-chat-logs": ScrollText,
  staff: UserCog,
  settings: Settings,
  billing: CreditCard,
};

// Active-state match. Must be computed CLIENT-side from usePathname(): the (dashboard) layout —
// and the sidebar/topbar it renders — is NOT re-rendered on a client-side navigation between
// /dashboard/* pages (App Router preserves layouts), so a server-read x-pathname header froze the
// highlight on whichever page was loaded first (confirmed live in the 6.1 final audit: clicking
// "Staff" left "Dashboard Home" highlighted).
export function isNavSectionActive(href: string, pathname: string): boolean {
  return href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(`${href}/`);
}
