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
    <footer className="bg-muted/30">
      <Container className="py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="flex flex-col gap-3">
            <span className="text-lg font-bold tracking-tight">AgroSphere</span>
            <p className="text-sm text-muted-foreground">
              Smart crop protection and precision farming tools for modern agriculture.
            </p>
            <a
              href={STATUS_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {status && (
                <span
                  className={
                    status.operational
                      ? "size-2 rounded-full bg-green-500"
                      : "size-2 rounded-full bg-destructive"
                  }
                  aria-hidden="true"
                />
              )}
              Status
            </a>
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-foreground">Product</h3>
            {PRODUCT_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-foreground">Company</h3>
            {COMPANY_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-foreground">Legal</h3>
            {LEGAL_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="mt-10 border-t pt-6">
          <p className="text-sm text-muted-foreground">
            &copy; {year} AgroSphere. All rights reserved.
          </p>
        </div>
      </Container>
    </footer>
  );
}
