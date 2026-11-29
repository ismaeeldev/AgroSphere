import type { Metadata } from "next";
import { Suspense } from "react";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { MarketingNavbar } from "@/components/marketing/layout/MarketingNavbar";
import { MarketingFooter } from "@/components/marketing/layout/MarketingFooter";
import { MarketingBreadcrumbs } from "@/components/marketing/layout/MarketingBreadcrumbs";
import { HashScroll } from "@/components/marketing/layout/HashScroll";
import { NavigationProgressBar } from "@/components/marketing/layout/NavigationProgressBar";
import { ScrollProgress } from "@/components/marketing/motion";
import { rootDomain, schemeFor, tenantStoreUrl } from "@/lib/tenant-host";
import { getLivePlanSummary } from "@/lib/billing/live-plans";
import { SkipLink } from "@/components/shared/SkipLink";

// metadataBase makes every relative canonical / og:image in lib/seo/marketing-meta.ts absolute on the marketing host.
// Per-page titles read "<Page> | AgroSphere"; the root layout title is only the fallback for the home page.
export const metadata: Metadata = {
  metadataBase: new URL(`${schemeFor()}://${rootDomain()}`),
  title: { default: "AgroSphere | Smart Crop Protection", template: "%s | AgroSphere" },
};

// Zero tenant context, per SRS 1.11: this layout never resolves a tenant or checks a session. "Already have a store?" is a
// plain link to that store's own /dashboard/login (tenant login lives on the tenant host, there is no central sign-in).
export default async function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const origin = `${schemeFor()}://${rootDomain()}`;
  const offers = (await getLivePlanSummary()).map((p) => ({ name: p.name, price: p.price }));
  return (
    <>
      {/* useSearchParams() inside the bar needs a Suspense boundary or prerendering fails */}
      <Suspense fallback={null}>
        <NavigationProgressBar />
      </Suspense>
      <SkipLink />
      <HashScroll />
      <ScrollProgress />
      <MarketingBreadcrumbs origin={origin} offers={offers} />
      <MarketingNavbar demoUrl={tenantStoreUrl("demo")} />
      <main id="main-content" tabIndex={-1} className="relative isolate min-h-svh outline-none">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] overflow-hidden">
          <div className="mk-blob absolute -right-24 -top-32 size-[480px] rounded-full bg-secondary/15 blur-[110px]" />
          <div className="mk-blob mk-blob-b absolute -left-32 top-24 size-[380px] rounded-full bg-accent/10 blur-[100px]" />
        </div>
        <div className="[&>div.py-16]:pt-36 [&>div.py-16]:pb-24">
          <ErrorBoundary>{children}</ErrorBoundary>
        </div>
      </main>
      <MarketingFooter />
    </>
  );
}
