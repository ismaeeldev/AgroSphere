import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { rootDomain, safeSubdomainLabel } from "@/lib/tenant-host";

export const metadata: Metadata = { title: "Store not found", robots: { index: false, follow: false } };

// Rendered via middleware.ts's rewrite for an unresolved subdomain (SRS 5.1.1 step 5) — the
// requested subdomain is interpolated into the message so it reads as "you made a typo," not a
// generic broken-link error. No navbar/footer chrome and no tenant branding (there's no resolved
// tenant to brand it with) — plain bg-background, per ThemeGuideline.md's generous-whitespace
// Storefront register.
export default async function TenantNotFoundPage({
  searchParams,
}: {
  searchParams: Promise<{ subdomain?: string }>;
}) {
  const subdomain = safeSubdomainLabel((await searchParams).subdomain);

  return (
    <main className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm">
        <EmptyState
          icon={SearchX}
          titleAs="h1"
          title="We couldn't find that store"
          description={`${subdomain ? `The address "${subdomain}"` : "This address"} doesn't match any AgroSphere storefront. Check the link for typos and try again.`}
        />
        <p className="mt-4 text-center text-sm"><a href={`${process.env.NEXT_PUBLIC_MARKETING_URL || `${process.env.NODE_ENV === "production" ? "https" : "http"}://${rootDomain()}`}/`} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">Go to AgroSphere</a></p>
      </div>
    </main>
  );
}
