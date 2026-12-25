import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getPageCopy } from "@/lib/storefront/page-copy";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit, attrsFor } from "@/lib/cms/edit-attrs";
import { EditableBlock } from "@/components/storefront/edit/EditableBlock";
import { EditModeBridgeLoader } from "@/components/storefront/edit/EditModeBridgeLoader";
import { BlockSlot } from "@/components/storefront/edit/BlockSlot";
import { SlotBlocks } from "@/components/storefront/edit/SlotBlocks";

// Module 7.1 — the Storefront's own 404, rendered INSIDE the tenant chrome (navbar/footer stay, so
// a farmer who mistyped a link can keep shopping). Reached via app/(storefront)/[...notFound] for
// unmatched paths and via notFound() from any storefront page. Before this existed an unknown
// path on a tenant subdomain fell through to Next's bare default 404 with the PLATFORM title
// ("AgroSphere | Smart Crop Protection") and no way back into the store (Pass IV item 16).
//
// The layout's title template turns this into "Page not found | {Tenant name}".
export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: false } };

// Plain class strings, not buttonVariants(): components/ui/button.tsx is a "use client" module, and
// calling its cva function from this Server Component throws at render time (found live: the 404
// crashed into error.tsx). Mirrors the default/outline button look.
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const BUTTON = "inline-flex h-11 items-center justify-center rounded-lg px-6 text-sm font-medium whitespace-nowrap transition-colors";

export default async function StorefrontNotFound() {
  // 17.10 10.3e: only the headline and helper text are owner copy (defaults = the built-in text); the search form and both buttons are fixed. Extra blocks go in the
  // single `main` slot below. Any failure here degrades to the built-in 404 (this is an error surface: it must never throw).
  let tenantId: string | undefined;
  let editMode = false;
  let copy: Awaited<ReturnType<typeof getPageCopy>> = {};
  try {
    const resolved = await resolveStorefrontTenant();
    if (resolved.kind === "active") {
      tenantId = resolved.tenant.tenantId;
      [copy, editMode] = await Promise.all([getPageCopy("not-found"), isEditModeFor(tenantId)]);
    }
  } catch {
    tenantId = undefined;
  }
  const hdr = copy["page-header"];
  const edit = editMode ? buildSectionEdit("not-found", "page-header") : undefined;
  return (
    <>
    {editMode && <EditModeBridgeLoader pageKey="not-found" buildId={process.env.NEXT_PUBLIC_BUILD_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "dev"} />}
    <EditableBlock edit={edit} style={hdr?.style} deviceVisibility={hdr?.deviceVisibility} tenantId={tenantId}>
    <section className="flex min-h-[78vh] items-center justify-center bg-background px-4 pb-24 pt-32">
      <div className="w-full max-w-xl space-y-6 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
          <SearchX className="size-7" aria-hidden="true" />
        </span>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary-ink">Error 404</p>
        <h1 {...attrsFor(edit, "headline")} className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">{hdr?.headline ?? <>We couldn&apos;t find that page</>}</h1>
        <p {...attrsFor(edit, "subheadline")} className="mx-auto max-w-md text-muted-foreground">
          {hdr?.subheadline ?? <>The link may be old or mistyped. Search the store, or head back and keep browsing.</>}
        </p>
        <form action="/products" method="get" role="search" className="mx-auto flex w-full max-w-md items-center gap-2">
          <input type="search" name="q" aria-label="Search products" placeholder="Search products, e.g. insecticide" className={cn("h-11 min-w-0 flex-1 rounded-full border bg-card px-5 text-sm placeholder:text-muted-foreground", FOCUS_RING)} />
          <button type="submit" className={cn(BUTTON, "h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90", FOCUS_RING)}>Search</button>
        </form>
        <div className="flex flex-col items-stretch justify-center gap-3 pt-2 sm:flex-row sm:items-center">
          <Link href="/" className={cn(BUTTON, "h-11 rounded-full bg-primary px-8 font-semibold text-primary-foreground hover:bg-primary/90", FOCUS_RING)}>
            Back to store
          </Link>
          <Link href="/products" className={cn(BUTTON, "h-11 rounded-full border bg-card px-8 font-semibold text-foreground hover:bg-muted", FOCUS_RING)}>
            Browse all products
          </Link>
        </div>
      </div>
    </section>
    </EditableBlock>
    <BlockSlot slot="main" editMode={editMode}>{tenantId && <SlotBlocks pageKey="not-found" slot="main" tenantId={tenantId} editMode={editMode} />}</BlockSlot>
    </>
  );
}
