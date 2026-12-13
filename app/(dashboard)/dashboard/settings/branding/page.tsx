import { guardCmsPage } from "@/lib/cms/route-guard";
import { readTheme } from "@/lib/cms/theme-service";
import { DEFAULT_STOREFRONT_THEME } from "@/lib/storefront/tenant-theme";
import { fontFamilyCss } from "@/lib/theme/fonts";
import { SettingsShell } from "@/components/dashboard/settings/SettingsShell";
import { currentUserCanManageDashboardTheme } from "@/lib/theme/dashboard-theme-route-guard";
import Link from "next/link";
import { BrandingEditor } from "@/components/dashboard/settings/BrandingEditor";

// Module 9.6 (SRS 3.10.1) - Brand & Theme. tenant_owner / tenant_admin / content_manager only.
export default async function BrandingPage() {
  const tenantId = await guardCmsPage();
  const { theme, version } = await readTheme(tenantId);
  const fontFamilies = {
    "geist-sans": "var(--font-geist-sans), system-ui, sans-serif",
    inter: fontFamilyCss("inter") ?? "var(--font-inter)",
    lora: fontFamilyCss("lora") ?? "serif",
  };
  return (
    <SettingsShell title="Brand and theme" description="Colors, typeface, logo and favicon for your storefront." showAppearance={await currentUserCanManageDashboardTheme()}>
    {/* SF-C task 2: SRS 0.6 (Tenant.name) + 2.2.1a - the store/legal name is corrected by platform_owner only; the subdomain is immutable. */}
    <p data-store-name-note className="mb-4 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
      Your store name is your registered company name and is changed by the AgroSphere team, not from this page. To correct it,{" "}
      <Link href="/dashboard/support" className="font-medium text-primary-ink underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">contact AgroSphere support</Link>.
      Your store address (subdomain) cannot be changed.
    </p>
    <BrandingEditor initial={theme} version={version} defaults={{ primaryColor: DEFAULT_STOREFRONT_THEME.primaryColor, secondaryColor: DEFAULT_STOREFRONT_THEME.secondaryColor, accentColor: DEFAULT_STOREFRONT_THEME.accentColor, fontFamily: DEFAULT_STOREFRONT_THEME.fontFamily }} fontFamilies={fontFamilies} />
    </SettingsShell>
  );
}

export const metadata = { title: "Branding settings | AgroSphere" };
