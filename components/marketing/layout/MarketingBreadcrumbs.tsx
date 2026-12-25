"use client";

import { usePathname } from "next/navigation";
import { JsonLd } from "@/components/marketing/JsonLd";
import { PAGE_NAMES } from "./nav-data";

export interface AppOffer { name: string; price: number }

// Route-keyed structured data, server-rendered (client components are SSR'd) so no page file has to remember it:
// BreadcrumbList (Home > Page) on every inner page, SoftwareApplication on the home page and /pricing.
// The offers mirror lib/plans.ts, which tests/marketing/marketing-pricing-accuracy.test.mts pins to billing.
export function MarketingBreadcrumbs({ origin, offers }: { origin: string; offers: AppOffer[] }) {
  const pathname = usePathname();
  const name = PAGE_NAMES[pathname];
  const showApp = pathname === "/" || pathname === "/pricing";
  return (
    <>
      {showApp && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "AgroSphere",
            applicationCategory: "BusinessApplication",
            operatingSystem: "Web",
            url: origin,
            description: "A storefront platform for crop-protection retailers: branded stores, inventory, dose calculator and AI crop diagnosis.",
            offers: offers.map((o) => ({ "@type": "Offer", name: o.name, price: o.price, priceCurrency: "USD", url: `${origin}/pricing` })),
          }}
        />
      )}
      {name && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
              { "@type": "ListItem", position: 2, name, item: `${origin}${pathname}` },
            ],
          }}
        />
      )}
    </>
  );
}
