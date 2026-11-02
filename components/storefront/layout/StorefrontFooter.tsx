import { Container } from "@/components/shared/Container";
import Link from "next/link";
import { Leaf } from "lucide-react";
import { cn } from "@/lib/utils";
import { splitWordmark } from "@/lib/storefront/wordmark";

// Module 7.1 — the EXISTING single-tenant footer (relocated by Module 1.4), wired to tenant data.
// Same 4-column grid + bottom bar (2-up link columns below lg so a phone doesn't scroll three
// stacked single-column lists; extra bottom padding at every width so the fixed ChatbotFAB (and its desktop tooltip) never sits on
// top of the legal links at the end of the page — Pass IV mobile audit); what changed:
//  - Brand block: tenant logo (TenantTheme.logoUrl) or the Leaf + two-tone wordmark built from
//    Tenant.name — no literal brand string remains (SRS 3.10.6's AgriVision/AgroSphere fix landed
//    in Module 1.4; making the name data-driven removes the literal it could regress through).
//  - Copyright line reads the SAME tenantName as the wordmark (one source → can't disagree).
//  - Hardcoded dark-glass / brand-green hex values → --tenant-chrome / --tenant-secondary CSS custom properties.
//
// Link-target audit (every original link target was a dead `href="#"`, so nothing was
// "tenant vs platform" yet — each was classified here):
//  - TENANT-specific (this storefront's own pages/data): "Products" column = the tenant's live
//    Category rows (link to /products?category=<id> — Module 7.3's filter param), "Explore" and
//    "Support" columns = this storefront's real routes (/case-studies, /nearby-help,
//    /precision-dose, /#contact, /chatbot, /profile). Original labels with no page anywhere in the
//    codebase (About Us, Careers, Blog, Global Branches, Help Center, Shipping Information,
//    Returns Policy) are not rendered rather than shipped as dead links — they need tenant CMS
//    pages (Module 9.6) to point at.
//  - PLATFORM-shared: Privacy Policy / Terms of Service → Module 4.9's platform legal pages on the
//    ROOT domain (absolute URL — those pages live in the (marketing) route group, which has no
//    tenant context by design). No tenant-authored legal page model exists in the schema.
//  - Social icons: removed — they were dead `#` links with no accessible names, and no tenant
//    social-profile field exists yet to source real URLs from.

export type StorefrontFooterProps = {
  tenantName: string;
  logoUrl: string | null;
  categories: { id: string; name: string }[];
  /** Module 9.4: tenant-owned support contact (Tenant.supportEmail/Phone/Hours); each null when unset. */
  support?: { email: string | null; phone: string | null; hours: string | null };
  platformLegalBaseUrl: string;
  /** Module 9.6: optional pages the tenant disabled - their footer links are omitted. */
  hiddenPageKeys?: string[];
};

const FOCUS_RING = "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const LINK = cn("inline-flex min-h-11 items-center underline-offset-4 transition-colors hover:text-white hover:underline md:min-h-0", FOCUS_RING);

const EXPLORE_LINKS = [
  { label: "Farm Results", href: "/case-studies", pageKey: "case-studies" },
  { label: "Nearby Help", href: "/nearby-help", pageKey: "nearby-help" },
  { label: "Precision Dose", href: "/precision-dose", pageKey: "precision-dose" },
];

const SUPPORT_LINKS = [
  { label: "Contact Us", href: "/#contact" },
  { label: "AI Assistant", href: "/chatbot" },
  { label: "My Account", href: "/profile" },
];

export function StorefrontFooter({ tenantName, logoUrl, categories, support, platformLegalBaseUrl, hiddenPageKeys = [] }: StorefrontFooterProps) {
  const exploreLinks = EXPLORE_LINKS.filter((l) => !hiddenPageKeys.includes(l.pageKey));
  const [wordmarkHead, wordmarkTail] = splitWordmark(tenantName);

  return (
    <footer className="bg-primary-glass text-white/80 pt-12 md:pt-16 pb-28 border-t border-white/10">
      <Container>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10 md:gap-12 mb-10 md:mb-12">
          {/* Brand */}
          <div className="col-span-2 lg:col-span-1 space-y-4">
            <Link href="/" className={cn("flex items-center gap-2", FOCUS_RING)}>
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUrl} alt={tenantName} className="h-9 w-auto max-w-[180px] object-contain" />
              ) : (
                <>
                  <Leaf className="h-8 w-8 text-[color:var(--secondary)]" aria-hidden="true" />
                  <span className="text-2xl font-bold text-white tracking-tight">
                    {wordmarkHead}
                    {wordmarkTail && <span className="text-[color:var(--secondary)]">{wordmarkTail}</span>}
                  </span>
                </>
              )}
            </Link>
            <p className="text-white/70 text-sm max-w-sm">
              Smart crop protection for modern agriculture. Providing trusted pesticide, herbicide, and organic farming solutions to farmers worldwide.
            </p>
          </div>

          {/* Explore (tenant storefront routes) */}
          <div>
            <h4 className="text-white font-semibold mb-4 md:mb-6">Explore</h4>
            <ul className="space-y-3 text-sm">
              {exploreLinks.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={LINK}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Products (tenant's live categories) */}
          <div>
            <h4 className="text-white font-semibold mb-4 md:mb-6">Products</h4>
            <ul className="space-y-3 text-sm">
              {categories.map((c) => (
                <li key={c.id}>
                  {/* Module 7.3: deep-links to that category's filtered catalog (same ?category=<id> param the Home Categories cards use). */}
                  <Link href={`/products?category=${encodeURIComponent(c.id)}`} className={LINK}>{c.name}</Link>
                </li>
              ))}
              <li>
                <Link href="/products" className={LINK}>All Products</Link>
              </li>
            </ul>
          </div>

          {/* Support */}
          <div>
            <h4 className="text-white font-semibold mb-4 md:mb-6">Support</h4>
            <ul className="space-y-3 text-sm">
              {SUPPORT_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={LINK}>{l.label}</Link>
                </li>
              ))}
            </ul>
            {/* Module 9.4 (SRS 3.9.1): the TENANT's own support contact - rendered only once set. */}
            {support?.email && (
              <address data-testid="footer-support" className="mt-5 space-y-1 text-sm not-italic text-white/70">
                <p>
                  <a href={`mailto:${support.email}`} className={LINK}>{support.email}</a>
                </p>
                {support.phone && (
                  <p>
                    <a href={`tel:${support.phone.replace(/[^\d+]/g, "")}`} className={LINK}>{support.phone}</a>
                  </p>
                )}
                {support.hours && <p className="text-white/70">{support.hours}</p>}
              </address>
            )}
          </div>
        </div>

        <div className="border-t border-white/10 pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-white/70">
          <p>© {new Date().getFullYear()} {tenantName}. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <a href={`${platformLegalBaseUrl}/privacy`} className={cn("hover:text-white transition-colors", FOCUS_RING)}>
              Privacy Policy
            </a>
            <a href={`${platformLegalBaseUrl}/terms`} className={cn("hover:text-white transition-colors", FOCUS_RING)}>
              Terms of Service
            </a>
          </div>
        </div>
      </Container>
    </footer>
  );
}
