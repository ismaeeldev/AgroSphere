import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { getStatusIndicator } from "@/lib/status-page";

const PRODUCT_LINKS = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/security", label: "Security & Trust" },
];

const COMPANY_LINKS = [
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

const LEGAL_LINKS = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/dpa", label: "DPA" },
];

// TODO: Module 0.13's status-page provider was never actually provisioned (no real
// status.agrosphere.com URL exists yet) — using a clearly-marked placeholder href rather than
// fabricating a fake third-party domain that looks real but resolves nowhere. Replace with the
// real provider URL once Module 0.13 is completed.
const STATUS_PAGE_URL = "#status-tbd";

// Per SRS 0.3d: one footer rendered once per interface, via (marketing)/layout.tsx only.
export async function MarketingFooter() {
  const status = await getStatusIndicator();
  const year = new Date().getFullYear();

  return (
    <footer className="relative border-t border-border/80 bg-card/60 backdrop-blur-xl print:hidden overflow-hidden">
      {/* Ambient background glow */}
      <div className="pointer-events-none absolute left-1/2 bottom-0 -z-10 h-72 w-full max-w-7xl -translate-x-1/2 rounded-full bg-gradient-to-t from-secondary/5 via-secondary/5 to-transparent blur-3xl" />

      <Container className="pt-16 pb-12">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-5 lg:gap-12">
          {/* Brand & mission statement */}
          <div className="flex flex-col gap-4 lg:col-span-2">
            <Link href="/" className="group inline-flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#2E7D32] to-primary shadow-md shadow-primary/20 transition-transform duration-200 group-hover:scale-105">
                <svg
                  className="size-5 text-white"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                </svg>
              </div>
              <span className="font-heading text-xl font-extrabold tracking-tight text-foreground">
                Agro<span className="text-[#2E7D32]">Sphere</span>
              </span>
            </Link>

            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              Empowering modern crop-protection retail with branded digital storefronts, multi-tenant inventory control, and precision AI agronomy.
            </p>

            {/* Live system health badge */}
            <div className="mt-1 flex items-center gap-3">
              <a
                href={STATUS_PAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-background/80 px-3 py-1 text-xs font-medium text-foreground/80 shadow-xs backdrop-blur-sm transition-colors hover:border-border hover:text-foreground"
              >
                <span className="relative flex size-2">
                  <span className={status?.operational ? "absolute inline-flex size-full animate-ping rounded-full bg-secondary opacity-75" : "absolute inline-flex size-full animate-ping rounded-full bg-destructive opacity-75"} />
                  <span className={status?.operational ? "relative inline-flex size-2 rounded-full bg-secondary" : "relative inline-flex size-2 rounded-full bg-destructive"} />
                </span>
                <span>{status?.operational ? "All Systems Operational" : "Service Disruption Reported"}</span>
              </a>
            </div>
          </div>

          {/* Product links */}
          <div className="flex flex-col gap-3">
            <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-foreground">
              Product
            </h3>
            <ul className="flex flex-col gap-2.5">
              {PRODUCT_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-all duration-200 hover:text-[#2E7D32]"
                  >
                    <span className="transition-transform duration-200 group-hover:translate-x-1">{link.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Company links */}
          <div className="flex flex-col gap-3">
            <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-foreground">
              Company
            </h3>
            <ul className="flex flex-col gap-2.5">
              {COMPANY_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-all duration-200 hover:text-[#2E7D32]"
                  >
                    <span className="transition-transform duration-200 group-hover:translate-x-1">{link.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Legal & Compliance links */}
          <div className="flex flex-col gap-3">
            <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-foreground">
              Legal &amp; Trust
            </h3>
            <ul className="flex flex-col gap-2.5">
              {LEGAL_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-all duration-200 hover:text-[#2E7D32]"
                  >
                    <span className="transition-transform duration-200 group-hover:translate-x-1">{link.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom copyright and compliance strip */}
        <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-border/60 pt-8 text-xs text-muted-foreground sm:flex-row">
          <p>&copy; {year} AgroSphere Inc. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link href="/privacy" className="hover:text-foreground transition-colors">Privacy Notice</Link>
            <span className="size-1 rounded-full bg-border" />
            <Link href="/terms" className="hover:text-foreground transition-colors">Terms of Service</Link>
            <span className="size-1 rounded-full bg-border" />
            <Link href="/security" className="hover:text-foreground transition-colors">Security Architecture</Link>
          </div>
        </div>
      </Container>
    </footer>
  );
}
