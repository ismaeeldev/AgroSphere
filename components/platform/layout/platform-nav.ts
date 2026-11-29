import { Building2, LineChart, LifeBuoy, ShieldAlert, CreditCard, Settings, ScrollText, Activity, Server } from "lucide-react";

// Single source for the Super Admin navigation, shared by the desktop/tablet PlatformSidebar (server) and the mobile drawer
// (client). Per 5.1's access table Billing/Audit are owner-only and shown DISABLED (not hidden) to platform_staff; the real
// boundary is always each destination route's own guard.
export interface PlatformNavItem {
  href: string;
  label: string;
  icon: typeof Building2;
  ownerOnly: boolean;
}

export const PLATFORM_NAV_ITEMS: PlatformNavItem[] = [
  { href: "/super-admin/tenants", label: "Tenants", icon: Building2, ownerOnly: false },
  { href: "/super-admin/analytics", label: "Analytics", icon: LineChart, ownerOnly: false },
  { href: "/super-admin/support", label: "Support", icon: LifeBuoy, ownerOnly: false },
  { href: "/super-admin/moderation", label: "Moderation", icon: ShieldAlert, ownerOnly: false },
  { href: "/super-admin/observability", label: "Observability", icon: Activity, ownerOnly: false },
  { href: "/super-admin/system", label: "System", icon: Server, ownerOnly: false },
  { href: "/super-admin/billing", label: "Billing", icon: CreditCard, ownerOnly: true },
  // Module 13.3: Settings expands into its own children, each with its own gate.
  { href: "/super-admin/settings", label: "Settings", icon: Settings, ownerOnly: false },
  { href: "/super-admin/audit", label: "Audit", icon: ScrollText, ownerOnly: true },
];

export const PLATFORM_SETTINGS_CHILDREN = [
  { href: "/super-admin/settings/staff", label: "Staff", ownerOnly: true },
  { href: "/super-admin/settings/announcements", label: "Announcements", ownerOnly: false },
  { href: "/super-admin/settings/seeds", label: "Content seeds", ownerOnly: true },
  { href: "/super-admin/settings/marketing", label: "Marketing site", ownerOnly: false },
  { href: "/super-admin/settings/marketing/legal", label: "Legal pages", ownerOnly: true },
  { href: "/super-admin/settings/features", label: "Feature flags", ownerOnly: true },
  { href: "/super-admin/settings/billing", label: "Billing settings", ownerOnly: true },
  { href: "/super-admin/settings/ai", label: "AI trial", ownerOnly: true },
  { href: "/super-admin/settings/system-health", label: "Email log", ownerOnly: true },
  { href: "/super-admin/settings/legal-acceptance", label: "Legal acceptances", ownerOnly: true },
];

// ---- P4 additions (additive) ----
export const PLATFORM_NAV_GROUPS: { label: string; hrefs: string[] }[] = [
  { label: "Overview", hrefs: ["/super-admin/analytics"] },
  { label: "Tenants", hrefs: ["/super-admin/tenants"] },
  { label: "Revenue", hrefs: ["/super-admin/billing"] },
  { label: "Platform", hrefs: ["/super-admin/observability", "/super-admin/system"] },
  { label: "Support & Safety", hrefs: ["/super-admin/support", "/super-admin/moderation", "/super-admin/audit"] },
  { label: "Settings", hrefs: ["/super-admin/settings"] },
];

/** Sub-route aware active matching: /super-admin itself highlights Analytics. */
export function isPlatformNavActive(pathname: string, href: string): boolean {
  if (pathname === href || pathname.startsWith(href + "/")) return true;
  return href === "/super-admin/analytics" && (pathname === "/super-admin" || pathname === "/super-admin/");
}

export const PLATFORM_BREADCRUMB_LABELS: Record<string, string> = {
  "super-admin": "Platform",
  tenants: "Tenants",
  analytics: "Analytics",
  support: "Support",
  moderation: "Moderation",
  observability: "Observability",
  system: "System",
  billing: "Billing",
  settings: "Settings",
  audit: "Audit",
  staff: "Staff",
  announcements: "Announcements",
  seeds: "Content seeds",
  marketing: "Marketing site",
  legal: "Legal pages",
  features: "Feature flags",
  "mfa-setup": "MFA setup",
};
