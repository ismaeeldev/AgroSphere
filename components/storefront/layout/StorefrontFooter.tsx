import { Container } from "@/components/shared/Container";
import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { BrandMark } from "./BrandMark";
import { FooterNewsletter } from "./FooterNewsletter";
import { InstallAppLink } from "./PwaClient";
import { cn } from "@/lib/utils";
import { splitWordmark } from "@/lib/storefront/wordmark";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { LockedRegion } from "@/components/storefront/edit/LockedRegion";
import { DEFAULT_COPYRIGHT_TEXT, DEFAULT_FOOTER_TAGLINE, type ResolvedFooter } from "@/lib/cms/nav-model";

export type StorefrontFooterProps = {
  tenantName: string;
  logoUrl: string | null;
  categories: { id: string; name: string }[];
  support?: { email: string | null; phone: string | null; hours: string | null };
  /** F-1112: the store's dealer licence line, shown with the legal text. */
  dealerLicence?: string | null;
  /** F-2770: registration number and tax ID line. */
  registrationLine?: string | null;
  platformLegalBaseUrl: string;
  hiddenPageKeys?: string[];
  chatLive?: boolean;
  diagnoseLive?: boolean;
  /** 17.10 10.4: the resolved footer model (lib/cms/nav-model resolveFooter). Absent = the built-in copy and links (HTML identical to before 10.4). */
  global?: ResolvedFooter;
  /** 17.10 10.4: edit-mode attributes of the footer section (undefined for every visitor: nothing is added to the HTML). */
  edit?: SectionEdit;
};

const FOCUS_RING = "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent";
// Footer text is solid white (never white/NN): the footer sits on the tenant's glass surface, which is
// only guaranteed 4.5:1 against FULL white (lib/theme/contrast.ts glassSurface); translucent white
// dropped to 3.3:1 on pale tenant primaries.
const LINK = cn(
  "inline-flex min-h-11 items-center text-sm text-white/90 underline-offset-4 decoration-white/50 transition-colors duration-200 hover:text-white hover:underline md:min-h-0",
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
export function StorefrontFooter({ tenantName, logoUrl, categories, support, dealerLicence, registrationLine, platformLegalBaseUrl, hiddenPageKeys = [], chatLive = false, diagnoseLive = false, global: g, edit }: StorefrontFooterProps) {
  const editMode = !!edit;
  const SUPPORT_LINKS = chatLive ? [...SUPPORT_LINKS_BASE, { label: "AI Assistant", href: "/chatbot" }] : SUPPORT_LINKS_BASE;
  const baseExplore = EXPLORE_LINKS.filter((l) => !hiddenPageKeys.includes(l.pageKey));
  const exploreLinks = diagnoseLive ? [...baseExplore, { label: "Diagnose a Crop Problem", href: "/diagnose", pageKey: "diagnose" }] : baseExplore;
  const [wordmarkHead, wordmarkTail] = splitWordmark(tenantName || "Store");

  return (
    <footer className="relative overflow-hidden border-t border-white/10 bg-gradient-to-b from-primary-glass to-[color-mix(in_srgb,var(--primary)_45%,black)] pb-24 pt-14 text-white md:pb-14 md:pt-16">
      <Container className="relative">
        {/* SF-C: no scroll reveal on the footer: it sits at the end of every page, so a hidden-until-seen state only produced an empty block in full-page captures and print. */}
        <div>
          <div className="mb-12 flex flex-col items-start justify-between gap-6 rounded-3xl border border-white/15 bg-white/[0.06] p-6 md:flex-row md:items-center md:p-8">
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
                    <span className="whitespace-nowrap text-xl font-bold tracking-tight text-white">
                      {wordmarkHead}
                      {wordmarkTail && <span className="text-white">{wordmarkTail}</span>}
                    </span>
                  </>
                )}
              </Link>
              <p className="max-w-sm text-sm leading-relaxed text-white" {...attrsFor(edit, "tagline")}>{g?.tagline ?? DEFAULT_FOOTER_TAGLINE}</p>
              {g?.aboutText ? <p className="max-w-sm text-sm leading-relaxed text-white" data-testid="footer-about" {...attrsFor(edit, "aboutText")}>{g.aboutText}</p> : null}
              {g && g.social.length > 0 ? (
                <ul data-testid="footer-social" aria-label="Social media" className="flex flex-wrap gap-x-4 gap-y-1">
                  {g.social.map((l) => (
                    <li key={l.href} {...attrsFor(edit, `item:social:${l.editIndex}`)}>
                      <a href={l.href} target="_blank" rel="noopener noreferrer nofollow ugc" className={LINK} {...attrsFor(edit, `list:social:${l.editIndex}:label`)}>{l.name}</a>
                    </li>
                  ))}
                </ul>
              ) : null}
              <FooterNewsletter storeName={tenantName.trim()} />
            </div>

            <nav aria-label="Explore">
              <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white md:mb-6">Explore</h4>
              <ul className="space-y-3">
                <li><Link href="/products" className={LINK}>All Products</Link></li>
                {exploreLinks.map((l) => (
                  <li key={l.href}><Link href={l.href} className={LINK}>{l.label}</Link></li>
                ))}
              </ul>
            </nav>

            {categories.length > 0 && (
              <nav aria-label="Product categories">
                <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white md:mb-6">Products</h4>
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
              <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white md:mb-6">Support</h4>
              <ul className="space-y-3">
                {SUPPORT_LINKS.map((l) => (
                  <li key={l.href}><Link href={l.href} className={LINK}>{l.label}</Link></li>
                ))}
              </ul>
              {(support?.email || g?.contactAddress) && (
                <address data-testid="footer-support" className="mt-5 space-y-1 text-sm not-italic text-white [overflow-wrap:anywhere]">
                  {support?.email && <p><a href={`mailto:${support.email}`} className={cn(LINK, "inline-flex min-h-11 items-center")}>{support.email}</a></p>}
                  {support?.email && support.phone && (
                    <p><a href={`tel:${support.phone.replace(/[^\d+]/g, "")}`} className={LINK}>{support.phone}</a></p>
                  )}
                  {support?.email && whatsappHref(support.phone) && (
                    <p><a href={whatsappHref(support.phone)!} target="_blank" rel="noopener noreferrer" className={LINK}>Chat on WhatsApp</a></p>
                  )}
                  {support?.email && support.hours && <p>{support.hours}</p>}
                  {g?.contactAddress && <p data-testid="footer-address" {...attrsFor(edit, "contactAddress")}>{g.contactAddress}</p>}
                </address>
              )}
            </div>

            {g?.columns.map((c) => (
              <nav key={c.name} aria-label={c.name} data-testid="footer-column">
                <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white [overflow-wrap:anywhere] md:mb-6">{c.name}</h4>
                <ul className="space-y-3">
                  {c.links.map((l) => (
                    <li key={`${l.href}|${l.name}`} {...attrsFor(edit, `item:links:${l.editIndex}`)}>
                      {l.external ? (
                        <a href={l.href} target="_blank" rel="noopener noreferrer nofollow ugc" className={cn(LINK, "[overflow-wrap:anywhere]")} {...attrsFor(edit, `list:links:${l.editIndex}:label`)}>{l.name}</a>
                      ) : (
                        <Link href={l.href} className={cn(LINK, "[overflow-wrap:anywhere]")} {...attrsFor(edit, `list:links:${l.editIndex}:label`)}>{l.name}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}

            <LockedRegion regionId="policy-links" label="Privacy, terms and returns links" editMode={editMode}>
            <nav aria-label="Policies">
              <h4 className="mb-5 text-xs font-bold uppercase tracking-[0.18em] text-white md:mb-6">Policies</h4>
              <ul className="space-y-3">
                {POLICY_LINKS.map((l) => (
                  <li key={l.href}><Link href={l.href} className={LINK}>{l.label}</Link></li>
                ))}
              </ul>
              {dealerLicence && <p data-testid="footer-dealer-licence" className="mt-4 max-w-[16rem] text-xs leading-relaxed text-white [overflow-wrap:anywhere]">{dealerLicence}</p>}
              {registrationLine && <p data-testid="footer-registration" className="mt-2 max-w-[16rem] text-xs leading-relaxed text-white [overflow-wrap:anywhere]">{registrationLine}</p>}
              <p className="mt-4 max-w-[16rem] text-xs leading-relaxed text-white">Only essential cookies (sign-in, cart). No tracking or advertising cookies.</p>
            </nav>
            </LockedRegion>
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-sm text-white/85 md:flex-row">
          <p>© {new Date().getFullYear()} {tenantName.trim()}{`. ${g?.copyrightText ?? DEFAULT_COPYRIGHT_TEXT} `}<span className="whitespace-nowrap">Powered by AgroSphere</span></p>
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
