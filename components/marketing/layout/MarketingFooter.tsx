import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { getStatusIndicator } from "@/lib/status-page";
import { BrandMark } from "./BrandMark";
import { FooterBackToTop } from "./FooterBackToTop";
import { FOOTER_COLUMNS } from "./nav-data";

// Per SRS 0.3d: one footer rendered once per interface, via (marketing)/layout.tsx (and the marketing 404) only.
// The in-app /status page (synthetic checks) is the status page. NEXT_PUBLIC_STATUS_PAGE_URL, when set, points the badge at an external provider.
const STATUS_PAGE_URL = process.env.NEXT_PUBLIC_STATUS_PAGE_URL || null;

const linkCls = "inline-flex min-h-8 items-center rounded-sm text-sm text-muted-foreground outline-none transition-colors hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none max-md:min-h-11";

export async function MarketingFooter() {
  const status = await getStatusIndicator();
  const year = new Date().getFullYear();

  // Three honest states: unknown (no health data) makes no health claim, operational is green, a reported incident is red.
  const badgeInner =
    status === null ? (
      <span>System status</span>
    ) : (
      <>
        <span className="relative flex size-2">
          <span className={`absolute inline-flex size-full rounded-full opacity-75 motion-safe:animate-ping ${status.operational ? "bg-secondary" : "bg-destructive"}`} />
          <span className={`relative inline-flex size-2 rounded-full ${status.operational ? "bg-secondary" : "bg-destructive"}`} />
        </span>
        <span>{status.operational ? "All systems operational" : "Service disruption reported"}</span>
      </>
    );
  const badgeCls = "inline-flex min-h-11 items-center gap-2 rounded-full border border-border/80 bg-background px-3.5 text-xs font-medium text-foreground/80 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none";

  return (
    <footer className="relative isolate overflow-hidden border-t border-border/80 bg-card/60 print:hidden">
      <Container className="pt-16 pb-10">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-6 lg:gap-10">
          <div className="col-span-2 flex flex-col items-start gap-4">
            <BrandMark size="lg" />
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              Branded storefronts, inventory control and AI agronomy for crop-protection retailers.
            </p>
            {status === null && !STATUS_PAGE_URL ? (
              <Link href="/status" className={badgeCls}>{badgeInner}</Link>
            ) : STATUS_PAGE_URL ? (
              <a href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer" className={badgeCls}>
                {badgeInner}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <Link href="/status" className={badgeCls}>{badgeInner}</Link>
            )}
          </div>

          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title} className="flex flex-col gap-3">
              <h2 className="font-heading text-xs font-bold uppercase tracking-wider text-foreground">{col.title}</h2>
              <ul className="flex flex-col gap-1">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className={linkCls}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* Trust row: only claims the product really makes (Stripe handles card payments, the security page documents the controls). */}
        <ul className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-1 border-y border-border/60 py-3 text-xs text-muted-foreground">
          <li><Link href="/security" className="inline-flex min-h-11 items-center rounded-sm font-medium text-foreground/80 outline-none hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring">Security &amp; trust</Link></li>
          <li className="inline-flex min-h-11 items-center">Card payments processed by Stripe</li>
          <li><Link href="/status" className="inline-flex min-h-11 items-center rounded-sm font-medium text-foreground/80 outline-none hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring">Live system status</Link></li>
          <li><Link href="/privacy#11-cookies" className="inline-flex min-h-11 items-center rounded-sm font-medium text-foreground/80 outline-none hover:text-primary-ink focus-visible:ring-2 focus-visible:ring-ring">Essential cookies only</Link></li>
        </ul>

        <div className="mt-6 flex flex-col items-start justify-between gap-4 text-xs text-muted-foreground sm:flex-row sm:items-center">
          <p>&copy; {year} AgroSphere. All rights reserved.</p>
          <FooterBackToTop />
        </div>
      </Container>

      {/* Closing brand moment: faded wordmark over a faint leaf-vein line pattern. Decorative only. */}
      <div aria-hidden="true" className="pointer-events-none relative -mt-2 select-none overflow-hidden">
        <svg className="absolute inset-0 size-full text-primary-ink opacity-[0.07]" focusable="false">
          <defs>
            <pattern id="mk-leaf-lines" width="64" height="64" patternUnits="userSpaceOnUse">
              <path d="M0 64C20 48 44 48 64 0M0 32C14 24 30 22 44 4" fill="none" stroke="currentColor" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#mk-leaf-lines)" />
        </svg>
        <p className="relative text-center font-display text-[17vw] font-semibold leading-[0.78] tracking-[-0.05em] text-foreground/[0.06] sm:text-[13.5vw]">AgroSphere</p>
      </div>
    </footer>
  );
}
