import { Store } from "lucide-react";
import { Card } from "@/components/ui/card";

// Module 7.1 — the Storefront's access-block page for a tenant that is suspended OR inside its
// soft-delete recovery window (deletedAt IS NOT NULL). ONE page for both states, same copy: the
// farmer has no reason to distinguish the two lifecycle states — only platform/tenant staff do.
//
// Rendered from TWO places, both with zero tenant context:
//  - app/(storefront)/layout.tsx, at the very top, BEFORE any TenantTheme/category/session read;
//  - app/tenant-suspended/page.tsx, the target of proxy.ts step 6's rewrite for a suspended
//    tenant's non-exempt path (outside the (storefront) route group, so no chrome at all).
//
// Deliberately chrome-free and takes NO props: it uses only the platform's neutral semantic
// tokens (bg-background / text-muted-foreground / Card), never --tenant-* variables, a logo, or
// the tenant's name — a suspended tenant does not get a branded "you're suspended" page, and the
// render cannot depend on tenant data that may be missing or malformed.
//
// Card is `flex flex-col gap-4` by default; `gap-0` lets the spec's `space-y-4` be the single
// source of vertical rhythm instead of doubling it.
// Platform contact page (absolute: the tenant host's own /contact is blocked while suspended). Server-evaluated env, no tenant data.
const ROOT = process.env.ROOT_DOMAIN || "localhost:3000";
const PLATFORM_CONTACT_HREF = `${/^(localhost|127[.])/.test(ROOT) ? "http" : "https"}://${ROOT}/contact`;

export function SuspendedStoreBlock({ footer }: { footer?: React.ReactNode } = {}) {
  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="max-w-md w-full p-8 text-center space-y-4 gap-0">
        <Store className="h-12 w-12 mx-auto text-muted-foreground" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-foreground [overflow-wrap:anywhere]">This store is temporarily unavailable</h1>
        <p className="text-sm text-muted-foreground">Please check back later.</p>
        <p className="text-sm text-muted-foreground" data-testid="suspended-order-data-note">
          Already placed an order? Use your order confirmation email, or <a href={PLATFORM_CONTACT_HREF} className="font-medium text-primary-ink underline underline-offset-4">contact the store or the platform</a> to request your order data.
        </p>
        {footer}
      </Card>
    </main>
  );
}
