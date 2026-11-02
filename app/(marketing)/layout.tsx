import { Suspense } from "react";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { MarketingNavbar } from "@/components/marketing/layout/MarketingNavbar";
import { MarketingFooter } from "@/components/marketing/layout/MarketingFooter";
import { NavigationProgressBar } from "@/components/marketing/layout/NavigationProgressBar";

// Zero tenant context, per SRS 1.11 — this layout never calls getCachedTenant (Module 3.2) or
// checks a NextAuth session (Module 3.1's tenant-auth config). A marketing-site visitor is never
// authenticated against the tenant system; any "already have an account?" link is a plain
// navigation link to /login, never a session check.
export default function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ErrorBoundary>
      {/* useSearchParams() inside the bar needs a Suspense boundary or prerendering fails */}
      <Suspense fallback={null}>
        <NavigationProgressBar />
      </Suspense>
      <MarketingNavbar />
      <main className="min-h-screen">
        {children}
      </main>
      <MarketingFooter />
    </ErrorBoundary>
  );
}
