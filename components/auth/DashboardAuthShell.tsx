import { headers } from "next/headers";
import { SkipLink } from "@/components/shared/SkipLink";
import { getTenantAuthBrand } from "@/lib/auth-ui/tenant-brand";
import { BrandPanel, type PanelVariant } from "./BrandPanel";
import { FieldArt } from "./FieldArt";
import { AuthThemeMarker } from "./AuthThemeMarker";
import { StoreAuthSplit } from "@/components/storefront/auth/StoreAuthSplit";
import { DASH_THEME_SCRIPT } from "@/lib/dashboard/theme-pref";
import "./auth.css";

// Storefront sign-in / sign-up copy. The poster is a frame from the looping field video (public/images/auth_video.mp4), so it shows while the video
// loads and for reduced-motion visitors with no visual jump. Plain, honest copy: only features the store really has.
const STORE_AUTH_ART = {
  customer: {
    side: "left",
    poster: "/brand/auth/video-poster.jpg",
    heading: "Pick up where you left off.",
    lead: "Your orders, saved products and reorders are all in your account.",
  },
  "customer-signup": {
    side: "right",
    poster: "/brand/auth/video-poster.jpg",
    heading: "Everything for your crops, in one account.",
    lead: "Save your cart, track orders and reorder in a tap.",
  },
  // Customer password help (forgot / reset). Staff who arrive from the dashboard keep the dashboard look.
  account: {
    side: "left",
    poster: "/brand/auth/video-poster.jpg",
    heading: "Let's get you back in.",
    lead: "Reset your password in a minute, then carry on where you left off.",
  },
} as const;

/** The tenant mark: uploaded logo (Cloudinary only, per CSP) or the store's initial in the tenant primary. Decorative: the name sits beside it. */
export function TenantLockup({ name, logoUrl, initial, sub }: { name: string; logoUrl: string | null; initial: string; sub?: string }) {
  return (
    <div className="auth-lockup">
      <span className="auth-lockup__mark" aria-hidden="true">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Cloudinary logo, already delivery-sized by the store; host is on the CSP allow-list
          <img src={logoUrl} alt="" width={40} height={40} />
        ) : (
          initial
        )}
      </span>
      <span className="min-w-0">
        <span className="auth-lockup__name block">{name}</span>
        {sub && <span className="auth-lockup__sub">{sub}</span>}
      </span>
    </div>
  );
}

/**
 * Split-screen frame for every tenant auth screen: form on the left, brand panel on the right (hidden below lg, where the compact lockup
 * above the form takes over). Server component: it reads the tenant from the trusted x-tenant-id header and, unless the surrounding
 * layout already injects the tenant theme (the storefront routes), emits the Dashboard theme override with the request nonce.
 */
export async function DashboardAuthShell({
  children,
  variant = "signin",
  injectTheme = true,
  sub = "Staff sign-in",
  embedded = false,
  staffTheme = false,
}: {
  children: React.ReactNode;
  variant?: PanelVariant;
  injectTheme?: boolean;
  sub?: string;
  /** Rendered inside a layout that already provides <main id="main-content"> and the skip link (storefront routes): no second landmark. */
  embedded?: boolean;
  /** Staff dashboard screens only: apply the saved dash-theme (light/dark/system). Storefront customer screens stay light. */
  staffTheme?: boolean;
}) {
  const [brand, h] = await Promise.all([getTenantAuthBrand(), headers()]);
  const nonce = h.get("x-nonce") ?? undefined;
  // Storefront customer screens: video split (form left on sign-in, right on sign-up) with a smooth slide between them. See StoreAuthSplit.
  if (variant === "customer" || variant === "customer-signup" || (variant === "account" && embedded && !staffTheme)) {
    const art = STORE_AUTH_ART[variant];
    return (
      <StoreAuthSplit side={art.side} brandName={brand.name} logoUrl={brand.logoUrl} heading={art.heading} lead={art.lead} poster={art.poster}>
        {children}
      </StoreAuthSplit>
    );
  }
  return (
    <div className="auth-root auth-dash" data-auth="dashboard">
      {injectTheme && brand.themeCss && <style id="dashboard-theme-override" nonce={nonce} dangerouslySetInnerHTML={{ __html: brand.themeCss }} />}
      {/* Staff screens honour the dashboard colour scheme (pre-paint script + marker). */}
      {staffTheme && <script nonce={nonce} dangerouslySetInnerHTML={{ __html: DASH_THEME_SCRIPT }} />}
      {staffTheme && <AuthThemeMarker />}
      {!embedded && <SkipLink />}
      <div className="auth-split">
        <Main embedded={embedded}>
          <div className="auth-mobile-brand au-rise">
            <FieldArt />
            <TenantLockup name={brand.name} logoUrl={brand.logoUrl} initial={brand.initial} sub={sub} />
          </div>
          <div className="auth-desk-brand au-rise">
            <TenantLockup name={brand.name} logoUrl={brand.logoUrl} initial={brand.initial} sub={sub} />
          </div>
          <div className="auth-split__inner">{children}</div>
          <p className="text-center text-xs text-muted-foreground lg:text-left">Secured by AgroSphere</p>
        </Main>
        <aside className="auth-split__panel" aria-label={`About ${brand.name}`}>
          <BrandPanel variant={variant} />
        </aside>
      </div>
    </div>
  );
}

function Main({ embedded, children }: { embedded: boolean; children: React.ReactNode }) {
  return embedded ? (
    <div className="auth-split__form">{children}</div>
  ) : (
    <main id="main-content" tabIndex={-1} className="auth-split__form">
      {children}
    </main>
  );
}
