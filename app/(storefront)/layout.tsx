import type { CSSProperties } from "react";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { ClientLayoutWrapper } from "@/components/storefront/layout/ClientLayoutWrapper";
import { StorefrontNavbar } from "@/components/storefront/layout/StorefrontNavbar";
import { StorefrontFooter } from "@/components/storefront/layout/StorefrontFooter";
import { SuspendedStoreBlock } from "@/components/storefront/SuspendedStoreBlock";
import { CartProvider } from "@/context/CartContext";
import { BrandProvider } from "@/components/storefront/layout/BrandContext";
import { AuthProvider } from "@/context/AuthContext";
import { Suspense } from "react";
import { RouteProgress } from "@/components/shared/RouteProgress";
import { ChatWidget } from "@/components/storefront/chatbot/ChatWidget";
import { getStorefrontChatbot } from "@/lib/ai/chat/storefront-gate";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { buildThemeOverrideCss, getStorefrontTheme, storefrontThemeCssVars } from "@/lib/storefront/tenant-theme";
import { getDisabledPageKeys } from "@/lib/storefront/page-config";
import { isPreviewActiveFor } from "@/lib/cms/preview-token";
import { fontFamilyCss } from "@/lib/theme/fonts";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getStorefrontGlobalRegions } from "@/lib/storefront/global-regions";
import { getCustomNavItems } from "@/lib/cms/custom-pages";
import { resolveFooter, resolveHeaderCta, resolveHeaderNav, FOOTER_LINKS_MAX, HEADER_NAV_MAX, SOCIAL_MAX } from "@/lib/cms/nav-model";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { isAboutAvailable } from "@/lib/storefront/about-content";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { AnnouncementBar } from "@/components/storefront/layout/AnnouncementBar";
import { getStorePolicies } from "@/lib/store-policies/server";
import { resolveStoreNotice } from "@/lib/store-policies/shared";
import { getCartItemCount } from "@/lib/cart/get-cart-item-count";
import { readAnonymousId } from "@/lib/guest-identity";
import { cookies, headers } from "next/headers";
import { EmailVerificationBanner } from "@/components/storefront/auth/EmailVerificationBanner";
import { AccountDeletedNotice } from "@/components/storefront/profile/AccountDeletedNotice";
import { CartMergedNotice } from "@/components/storefront/auth/CartMergedNotice";
import { CustomerSessionExpiryGuard } from "@/components/storefront/layout/CustomerSessionExpiryGuard";
import { isDemoTenantSubdomain } from "@/lib/diagnosis/demo-limit";
import { isVerifyBannerDismissed, VERIFY_BANNER_DISMISS_COOKIE } from "@/lib/storefront/verify-banner";

const GEIST_HEADING_CSS = "var(--font-geist-sans), system-ui, -apple-system, sans-serif"; // geist-sans has no override (null) in fontFamilyCss; as a HEADING over an Inter/Lora body it must be explicit

// Module 7.1 — the Storefront's tenant-aware chrome. Order of operations is load-bearing:
//
//  1. Resolve the tenant (Module 3.2's getCachedTenant, via resolveStorefrontTenant).
//  2. ACCESS CHECK FIRST: a suspended / soft-deleted (or otherwise non-active) tenant gets the
//     chrome-free SuspendedStoreBlock and NOTHING else — returned before TenantTheme, Category,
//     the session, or the cart is ever read, so the block page cannot be broken (or branded) by
//     missing/malformed tenant data. Module 5.5's rejectIfTenantSuspended/rejectIfTenantDeleted
//     guards are deliberately NOT used here: both take a Session and short-circuit when there is
//     none (they gate a tenant's OWN signed-in users on Dashboard API routes), while a Storefront
//     visitor is usually an anonymous guest. The authoritative signal for "this storefront is
//     blocked" is the resolved tenant record itself — the same one proxy.ts step 6 uses — and
//     the Dashboard-only billing-recovery allowlist does not apply here (SRS 2.2.3: Storefront
//     is fully blocked).
//  3. Only then: theme, chrome data and the customer session in parallel, then the cart count.
//
// AuthProvider (Module 7.5) no longer reads cookies or calls a backend: it re-exposes THIS
// layout's server-resolved `customer` to the legacy profile page's useAuth(). Module 7.5's
// EmailVerificationBanner renders at the top of the main content for an unverified customer, and
// CartMergedNotice shows the one-shot "Your cart items have been saved to your account" toast
// after a login/signup whose cart merge returned { merged: true }. CartProvider (Module 7.4) is no longer a client-only store
// — it is a thin view over the server-persisted cart whose addToCart is a server action, mounted
// here so any page's useCart().addToCart works; /cart nests its own provider seeded with the real
// cart. The chrome itself reads neither (the badge is getCartItemCount, server-side).

const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const PLATFORM_LEGAL_BASE_URL = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${ROOT_DOMAIN}`;

export async function generateMetadata(): Promise<Metadata> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") {
    // Neutral, non-tenant metadata for the block page (no tenant name leaks into the tab title).
    return { title: "Store unavailable", robots: { index: false, follow: false } };
  }
  const [{ tenantName }, theme] = await Promise.all([
    getStorefrontChromeData(resolved.tenant.tenantId),
    getStorefrontTheme(resolved.tenant.tenantId),
  ]);
  // Module 9.6: the tenant's uploaded favicon (SRS 3.10.1) replaces the platform one.
  const icons = theme.faviconUrl ? { icons: { icon: theme.faviconUrl } } : {};
  // Chrome-data read failed: a neutral title, never the root layout's platform "AgroSphere" one.
  // SF-A: metadataBase makes every relative canonical / og:image absolute on THIS tenant's own host (a relative canonical
  // is ignored by some crawlers); the default openGraph gives link previews the store name + logo when a page sets no own.
  const protocol = process.env.NODE_ENV === "production" ? "https" : "http";
  const metadataBase = new URL(`${protocol}://${resolved.subdomain}.${ROOT_DOMAIN}`);
  const openGraph = { type: "website" as const, ...(tenantName ? { siteName: tenantName } : {}), ...(theme.logoUrl ? { images: [{ url: theme.logoUrl }] } : {}) };
  if (!tenantName) return { title: "Store", metadataBase, openGraph, ...icons };
  return { title: { default: tenantName, template: `%s | ${tenantName}` }, metadataBase, openGraph, ...icons };
}

// SF-C: <meta name="theme-color"> follows the tenant primary (same cached theme the manifest uses); nothing for a blocked / unknown host.
export async function generateViewport(): Promise<Viewport> {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return {};
  return { themeColor: (await getStorefrontTheme(resolved.tenant.tenantId)).primaryColor };
}

export default async function StorefrontLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind === "blocked") return <SuspendedStoreBlock />;

  const { tenantId } = resolved.tenant;
  // SF1 perf: the cart badge (a ~2-round-trip tenant transaction) and the About check used to run AFTER this group, one after another;
  // they now start with it. The cart read still waits only on the (cheap, React-cache()d) customer lookup.
  const customerPromise = getStorefrontCustomer(tenantId);
  const cartCountPromise = customerPromise.then(async (c) => getCartItemCount(tenantId, c?.id, c ? undefined : await readAnonymousId()));
  const [theme, chrome, customer, disabledPages, preview, chatbot, cartCount, aboutLive, policies, globalRegions, customNav, editing] = await Promise.all([
    getStorefrontTheme(tenantId),
    getStorefrontChromeData(tenantId),
    customerPromise,
    getDisabledPageKeys(tenantId),
    isPreviewActiveFor(tenantId),
    getStorefrontChatbot(resolved.tenant),
    cartCountPromise,
    isAboutAvailable(), // SF3: the About link exists only while the page is published and enabled
    getStorePolicies(tenantId), // SF-C: announcement / closed notice (60 s tagged cache, shared with product/cart pages)
    getStorefrontGlobalRegions(tenantId), // 17.10 10.4: the owner's header / footer (one cached read; nothing stored = the built-in chrome)
    getCustomNavItems(tenantId), // 17.13: published custom pages flagged "show in menu" (one cached read)
    isEditModeFor(tenantId),
  ]);
  const notice = resolveStoreNotice(policies, new Date());
  // Module 9.6 step 2a: server-rendered override of the REAL --primary/--secondary/--accent tokens
  // (plain hex), or nothing at all when this tenant has never saved a theme.
  const themeCss = buildThemeOverrideCss(theme, fontFamilyCss(theme.fontFamily), theme.headingFontFamily ? fontFamilyCss(theme.headingFontFamily) ?? GEIST_HEADING_CSS : null);
  // Module 7.4: the badge reads the persisted cart — the customer's when logged in, otherwise the
  // guest's (keyed by lib/guest-identity.ts's signed anonymousId cookie, set by proxy.ts).
  const tenantName = chrome.tenantName || "Store";
  // Flow audit 16.2: Nearby Help is Standard+ (its page shows the farmer-locked card below that), so a Startup store does not advertise it in the navbar/footer.
  const navHiddenKeys = [...(resolved.tenant.plan === "startup" ? [...disabledPages, "nearby-help"] : disabledPages), ...(aboutLive ? [] : ["about"])];
  const diagnoseLive = resolved.tenant.plan === "business" && resolved.tenant.diagnosisEnabled;
  const navCtx = { hiddenPageKeys: navHiddenKeys, diagnoseLive, customNav };
  const headerNav = resolveHeaderNav(globalRegions.model.header, navCtx);
  const headerCta = resolveHeaderCta(globalRegions.model.header, navCtx);
  const footerModel = resolveFooter(globalRegions.model.footer, navCtx);
  // 17.10 10.4: edit-mode attributes (only the editor canvas ever gets them): every list index maps to itself, so the stored index is the attribute value.
  // Scope: the "Header & footer" editor entry loads the canvas with ?__scope=global (x-search is server-set by proxy.ts, never client-supplied): then every field is
  // editable. On every other page only the two BLOCKS are selectable (a click opens the Header & footer entry), so a text can never be edited on the wrong document.
  const scopeGlobal = editing && new URLSearchParams((await headers()).get("x-search") ?? "").get("__scope") === "global";
  const headerFull = editing ? buildSectionEdit("global", "header", { navItems: HEADER_NAV_MAX }) : undefined;
  const footerFull = editing ? buildSectionEdit("global", "footer", { links: FOOTER_LINKS_MAX, social: SOCIAL_MAX }) : undefined;
  const headerEdit = headerFull && (scopeGlobal ? headerFull : { block: headerFull.block, fields: {} });
  const footerEdit = footerFull && (scopeGlobal ? footerFull : { block: footerFull.block, fields: {} });
  // Module 7.5 — unverified customer, not dismissed in this browser session (≤24h).
  const showVerifyBanner =
    !!customer &&
    !customer.emailVerified &&
    !isVerifyBannerDismissed((await cookies()).get(VERIFY_BANNER_DISMISS_COOKIE)?.value, customer.id);

  const nonce = (await headers()).get("x-nonce") ?? undefined; // Module 14.4 CSP nonce for the inline <style> tags below
  return (
    <>
      {themeCss && <style id="tenant-theme-override" nonce={nonce} dangerouslySetInnerHTML={{ __html: themeCss }} />}
      {preview && (
        <>
          {/* Offsets the fixed navbar + page below the 36px bar (same --offline-banner-offset hook). */}
          <style nonce={nonce} dangerouslySetInnerHTML={{ __html: "html{--offline-banner-offset:36px}body{padding-top:36px}" }} />
          <div role="status" className="fixed inset-x-0 top-0 z-[70] flex h-9 items-center justify-center gap-3 bg-warning px-3 text-sm font-medium text-foreground">
            <span>Preview mode — this content is not yet live</span>
            {/* Route handler (clears the cookie, redirects home), not a page: a plain anchor is correct. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/storefront/preview/exit" className="underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Exit preview
            </a>
          </div>
        </>
      )}
    {/* Thin top bar that starts the instant any internal link is clicked, so a slow connection never looks frozen. */}
    <RouteProgress />
    <BrandProvider brand={{ name: tenantName, logoUrl: theme.logoUrl, chatLive: chatbot.live, legalBaseUrl: PLATFORM_LEGAL_BASE_URL, isDemo: isDemoTenantSubdomain(resolved.subdomain) }}>
    <AuthProvider user={customer}>
      <CartProvider>
        <ClientLayoutWrapper
          style={storefrontThemeCssVars(theme) as CSSProperties}
          navbar={
            <EditableBlock edit={headerEdit}>
            <StorefrontNavbar
              navItems={headerNav}
              cta={headerCta}
              edit={headerEdit}
              brand={{ name: tenantName, logoUrl: theme.logoUrl }}
              customer={customer ? { name: customer.name, email: customer.email } : null}
              cartCount={cartCount}
              categories={chrome.categories}
              chatLive={chatbot.live}
              diagnoseLive={diagnoseLive}
              hiddenPageKeys={navHiddenKeys}
            />
            </EditableBlock>
          }
          footer={
            <EditableBlock edit={footerEdit}>
            <StorefrontFooter
              global={footerModel}
              edit={footerEdit}
              tenantName={tenantName}
              logoUrl={theme.logoUrl}
              categories={chrome.categories.slice(0, 4)}
              support={chrome.support}
              dealerLicence={chrome.dealerLicence}
              registrationLine={chrome.registrationLine}
              platformLegalBaseUrl={PLATFORM_LEGAL_BASE_URL}
              chatLive={chatbot.live}
              diagnoseLive={diagnoseLive}
              hiddenPageKeys={navHiddenKeys}
            />
            </EditableBlock>
          }
          floating={
            chatbot.live ? (
              <Suspense fallback={null}>
                <ChatWidget assistantName={chatbot.assistantName} storeName={chatbot.storeName} />
              </Suspense>
            ) : null
          }
          announcement={notice ? <AnnouncementBar notice={notice} /> : null}
          banner={showVerifyBanner && customer ? <EmailVerificationBanner userId={customer.id} demo={isDemoTenantSubdomain(resolved.subdomain)} /> : null}
        >
          <CartMergedNotice />
          <AccountDeletedNotice />
          {customer ? <CustomerSessionExpiryGuard /> : null}
          <ErrorBoundary>{children}</ErrorBoundary>
        </ClientLayoutWrapper>
      </CartProvider>
    </AuthProvider>
    </BrandProvider>
    </>
  );
}
