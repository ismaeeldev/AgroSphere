import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClientLayoutWrapper } from "@/components/storefront/layout/ClientLayoutWrapper";
import { StorefrontNavbar } from "@/components/storefront/layout/StorefrontNavbar";
import { StorefrontFooter } from "@/components/storefront/layout/StorefrontFooter";
import { SuspendedStoreBlock } from "@/components/storefront/SuspendedStoreBlock";
import { CartProvider } from "@/context/CartContext";
import { AuthProvider } from "@/context/AuthContext";
import { Suspense } from "react";
import { ChatWidget } from "@/components/storefront/chatbot/ChatWidget";
import { getStorefrontChatbot } from "@/lib/ai/chat/storefront-gate";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { buildThemeOverrideCss, getStorefrontTheme, storefrontThemeCssVars } from "@/lib/storefront/tenant-theme";
import { getDisabledPageKeys } from "@/lib/storefront/page-config";
import { isPreviewActiveFor } from "@/lib/cms/preview-token";
import { fontFamilyCss } from "@/lib/theme/fonts";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getCartItemCount } from "@/lib/cart/get-cart-item-count";
import { readAnonymousId } from "@/lib/guest-identity";
import { cookies } from "next/headers";
import { EmailVerificationBanner } from "@/components/storefront/auth/EmailVerificationBanner";
import { AccountDeletedNotice } from "@/components/storefront/profile/AccountDeletedNotice";
import { CartMergedNotice } from "@/components/storefront/auth/CartMergedNotice";
import { isVerifyBannerDismissed, VERIFY_BANNER_DISMISS_COOKIE } from "@/lib/storefront/verify-banner";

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
  if (!tenantName) return { title: "Store", ...icons };
  return { title: { default: tenantName, template: `%s | ${tenantName}` }, ...icons };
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
  const [theme, chrome, customer, disabledPages, preview, chatbot] = await Promise.all([
    getStorefrontTheme(tenantId),
    getStorefrontChromeData(tenantId),
    getStorefrontCustomer(tenantId),
    getDisabledPageKeys(tenantId),
    isPreviewActiveFor(tenantId),
    getStorefrontChatbot(resolved.tenant),
  ]);
  // Module 9.6 step 2a: server-rendered override of the REAL --primary/--secondary/--accent tokens
  // (plain hex), or nothing at all when this tenant has never saved a theme.
  const themeCss = buildThemeOverrideCss(theme, fontFamilyCss(theme.fontFamily));
  // Module 7.4: the badge reads the persisted cart — the customer's when logged in, otherwise the
  // guest's (keyed by lib/guest-identity.ts's signed anonymousId cookie, set by proxy.ts).
  const anonymousId = customer ? undefined : await readAnonymousId();
  const cartCount = await getCartItemCount(tenantId, customer?.id, anonymousId);
  const tenantName = chrome.tenantName || "Store";
  // Module 7.5 — unverified customer, not dismissed in this browser session (≤24h).
  const showVerifyBanner =
    !!customer &&
    !customer.emailVerified &&
    !isVerifyBannerDismissed((await cookies()).get(VERIFY_BANNER_DISMISS_COOKIE)?.value, customer.id);

  return (
    <>
      {themeCss && <style id="tenant-theme-override" dangerouslySetInnerHTML={{ __html: themeCss }} />}
      {preview && (
        <>
          {/* Offsets the fixed navbar + page below the 36px bar (same --offline-banner-offset hook). */}
          <style dangerouslySetInnerHTML={{ __html: "html{--offline-banner-offset:36px}body{padding-top:36px}" }} />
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
    <AuthProvider user={customer}>
      <CartProvider>
        <ClientLayoutWrapper
          style={storefrontThemeCssVars(theme) as CSSProperties}
          navbar={
            <StorefrontNavbar
              brand={{ name: tenantName, logoUrl: theme.logoUrl }}
              customer={customer ? { name: customer.name, email: customer.email } : null}
              cartCount={cartCount}
              hiddenPageKeys={disabledPages}
            />
          }
          footer={
            <StorefrontFooter
              tenantName={tenantName}
              logoUrl={theme.logoUrl}
              categories={chrome.categories}
              support={chrome.support}
              platformLegalBaseUrl={PLATFORM_LEGAL_BASE_URL}
              hiddenPageKeys={disabledPages}
            />
          }
          floating={
            chatbot.live ? (
              <Suspense fallback={null}>
                <ChatWidget assistantName={chatbot.assistantName} />
              </Suspense>
            ) : null
          }
          banner={showVerifyBanner && customer ? <EmailVerificationBanner userId={customer.id} /> : null}
        >
          <CartMergedNotice />
          <AccountDeletedNotice />
          <ErrorBoundary>{children}</ErrorBoundary>
        </ClientLayoutWrapper>
      </CartProvider>
    </AuthProvider>
    </>
  );
}
