import { Container } from "@/components/shared/Container";
import Link from "next/link";
import { ArrowRight, Leaf, Sparkles } from "lucide-react";
import { BrandMark } from "./BrandMark";
import { FooterNewsletter } from "./FooterNewsletter";
import { InstallAppLink } from "./PwaClient";
import { cn } from "@/lib/utils";
import { splitWordmark } from "@/lib/storefront/wordmark";

export type StorefrontFooterProps = {
  tenantName: string;
  logoUrl: string | null;
  categories: { id: string; name: string }[];
  support?: { email: string | null; phone: string | null; hours: string | null };
  platformLegalBaseUrl: string;
  hiddenPageKeys?: string[];
  chatLive?: boolean;
  diagnoseLive?: boolean;
};

const FOCUS_RING = "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent";
// Footer text is solid white (never white/NN): the footer sits on the tenant's glass surface, which is
// only guaranteed 4.5:1 against FULL white (lib/theme/contrast.ts glassSurface); translucent white
// dropped to 3.3:1 on pale tenant primaries.
const LINK = cn(
  "inline-flex min-h-11 items-center text-sm text-white underline-offset-4 transition-all duration-300 hover:translate-x-1 hover:underline motion-reduce:hover:translate-x-0 md:min-h-0",
  FOCUS_RING
);

// SF3: a wa.me link only when the support phone is written in international form (+country code ...): a bare local number would open the wrong chat.
export function whatsappHref(phone: string | null | undefined): string | null {
  const p = (phone ?? "").trim();
  if (!p.startsWith("+")) return null;
  const digits = p.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null;
}

const EXPLORE_LINKS = [
  { label: "Farm Results", href: "/case-studies", pageKey: "case-studies" },
  { label: "Nearby Help", href: "/nearby-help", pageKey: "nearby-help" },
  { label: "Precision Dose", href: "/precision-dose", pageKey: "precision-dose" },
  { label: "About us", href: "/about", pageKey: "about" },
];

const POLICY_LINKS = [
  { label: "Shipping & returns", href: "/returns" },
  { label: "Privacy policy", href: "/policies/privacy" },
  { label: "Terms of sale", href: "/policies/terms" },
];

const SUPPORT_LINKS_BASE = [
  { label: "Contact Us", href: "/#contact" },
  { label: "My Account", href: "/profile" },
];

// Every link points at a page that exists; categories are the tenant's live rows; the support
// block shows only what the tenant has configured. No invented app/social links.
export function StorefrontFooter({ tenantName, logoUrl, categories, support, platformLegalBaseUrl, hiddenPageKeys = [], chatLive = false, diagnoseLive = false }: StorefrontFooterProps) {
  const SUPPORT_LINKS = chatLive ? [...SUPPORT_LINKS_BASE, { label: "AI Assistant", href: "/chatbot" }] : SUPPORT_LINKS_BASE;
  const baseExplore = EXPLORE_LINKS.filter((l) => !hiddenPageKeys.includes(l.pageKey));
  const exploreLinks = diagnoseLive ? [...baseExplore, { label: "Diagnose a Crop Problem", href: "/diagnose", pageKey: "diagnose" }] : baseExplore;
  const [wordmarkHead, wordmarkTail] = splitWordmark(tenantName || "Store");

  return (
    <footer className="relative overflow-hidden bg-gradient-to-b from-primary-glass to-[color-mix(in_srgb,var(--primary)_45%,black)] pb-24 pt-16 text-white md:pb-16 md:pt-20">
      <svg aria-hidden="true" viewBox="0 0 1440 40" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-6 w-full rotate-180 text-white sm:h-9">
        <path fill="currentColor" d="M0 40V15C240 -5 480 0 720 12s480 18 720 3v25z" />
      </svg>
      <Leaf className="pointer-events-none absolute -bottom-10 -right-6 h-72 w-72 -rotate-12 text-white/[0.04]" aria-hidden="true" />

      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-6 select-none truncate text-center text-[15vw] font-black leading-none tracking-tighter text-white/[0.035]">{tenantName.trim()}</span>
      <Container className="relative">
        {/* SF-C: no scroll reveal on the footer: it sits at the end of every page, so a hidden-until-seen state only produced an empty block in full-page captures and print. */}
        <div>
          <div className="mb-14 flex flex-col items-start justify-between gap-6 rounded-[2rem] border border-white/15 bg-white/[0.07] p-7 backdrop-blur md:flex-row md:items-center md:p-9">
            <div>
              <h3 className="text-2xl font-extrabold tracking-tight text-white md:text-3xl">Not sure which product fits your crop?</h3>
              <p className="mt-2 max-w-xl text-sm text-white md:text-base">{chatLive ? "Ask our AI crop assistant, or browse the full range and work out the right dose." : "Browse the full range and work out the right dose for your field."}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              {chatLive && (
                <Link href="/chatbot" className={cn("group inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-primary-ink shadow-lg motion-reduce:transform-none transition-all duration-300 hover:scale-[1.04] active:scale-[0.97]", FOCUS_RING)}>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Ask the AI assistant
                </Link>
              )}
              <Link href="/products" className={cn("group inline-flex h-12 items-center gap-2 rounded-full border border-white/30 px-6 text-sm font-semibold text-white transition-all duration-300 hover:bg-white/10 active:scale-[0.97]", FOCUS_RING)}>
                Shop products
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            </div>
          </div>
          <div className="mb-10 grid grid-cols-2 gap-x-8 gap-y-10 md:mb-12 md:gap-12 lg:grid-cols-5">
            <div className="col-span-2 space-y-4 lg:col-span-1">
              <Link href="/" className={cn("group inline-flex min-h-11 items-center gap-2.5", FOCUS_RING)}>
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- tenant logos are remote
                  <img src={logoUrl} alt={tenantName} className="h-9 w-auto max-w-[180px] object-contain" />
                ) : (
                  <>
                    <BrandMark tone="glass" className="h-10 w-10" />
                    <span className="text-2xl font-bold tracking-tight text-white">
                      {wordmarkHead}
                      {wordmarkTail && <span className="text-white">{wordmarkTail}</span>}
                    </span>
                  </>
                )}
              </Link>
              <p className="max-w-sm text-sm leading-relaxed text-white">
                Crop protection and farm inputs, with product guidance and a dose calculator for growers.
              </p>
              <FooterNewsletter storeName={tenantName.trim()} />
            </div>

            <nav aria-label="Explore">
              <h4 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white md:mb-6">Explore</h4>
              <ul className="space-y-3">
                <li><Link href="/products" className={LINK}>All Products</Link></li>
                {exploreLinks.map((l) => (
                  <li key={l.href}><Link href={l.href} className={LINK}>{l.label}</Link></li>
                ))}
              </ul>
            </nav>

            {categories.length > 0 && (
              <nav aria-label="Product categories">
                <h4 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white md:mb-6">Products</h4>
                <ul className="space-y-3">
                  {categories.map((c) => (
                    <li key={c.id}>
                      <Link href={`/products?category=${encodeURIComponent(c.id)}`} className={LINK}>{c.name}</Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            <div>
              <h4 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white md:mb-6">Support</h4>
              <ul className="space-y-3">
                {SUPPORT_LINKS.map((l) => (
                  <li key={l.href}><Link href={l.href} className={LINK}>{l.label}</Link></li>
                ))}
              </ul>
              {support?.email && (
                <address data-testid="footer-support" className="mt-5 space-y-1 text-sm not-italic text-white [overflow-wrap:anywhere]">
                  <p><a href={`mailto:${support.email}`} className={cn(LINK, "inline-flex min-h-11 items-center")}>{support.email}</a></p>
                  {support.phone && (
                    <p><a href={`tel:${support.phone.replace(/[^\d+]/g, "")}`} className={LINK}>{support.phone}</a></p>
                  )}
                  {whatsappHref(support.phone) && (
                    <p><a href={whatsappHref(support.phone)!} target="_blank" rel="noopener noreferrer" className={LINK}>Chat on WhatsApp</a></p>
                  )}
                  {support.hours && <p>{support.hours}</p>}
                </address>
              )}
            </div>

            <nav aria-label="Policies">
              <h4 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white md:mb-6">Policies</h4>
              <ul className="space-y-3">
                {POLICY_LINKS.map((l) => (
                  <li key={l.href}><Link href={l.href} className={LINK}>{l.label}</Link></li>
                ))}
              </ul>
              <p className="mt-4 max-w-[16rem] text-xs leading-relaxed text-white">Only essential cookies (sign-in, cart). No tracking or advertising cookies.</p>
            </nav>
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 text-sm text-white md:flex-row">
          <p>© {new Date().getFullYear()} {tenantName.trim()}. All rights reserved. <span className="whitespace-nowrap">Powered by AgroSphere</span></p>
          <div className="flex flex-wrap items-center justify-center gap-x-6">
            <InstallAppLink className={cn("inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-0", FOCUS_RING)} />
            <a href={`${platformLegalBaseUrl}/privacy`} className={cn("inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-0", FOCUS_RING)}>Platform privacy</a>
            <a href={`${platformLegalBaseUrl}/terms`} className={cn("inline-flex min-h-11 items-center underline-offset-4 hover:underline md:min-h-0", FOCUS_RING)}>Platform terms</a>
          </div>
        </div>
      </Container>
    </footer>
  );
}
