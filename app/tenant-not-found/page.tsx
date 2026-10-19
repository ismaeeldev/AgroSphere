import { SearchX } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";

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
  const { subdomain } = await searchParams;

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-8 shadow-sm">
        <EmptyState
          icon={SearchX}
          title="No such company"
          description={`The subdomain \`${subdomain ?? "unknown"}\` doesn't match any AgroSphere storefront. Check the link and try again.`}
        />
      </div>
    </div>
  );
}
