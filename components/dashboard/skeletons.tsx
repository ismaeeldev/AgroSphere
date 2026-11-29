import type { ReactNode } from "react";
import { PageHeaderSkeleton, ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";

// Dashboard skeleton building blocks. Each route's loading.tsx composes its OWN arrangement of these so the
// skeleton mirrors that page's real header, grid, cards, table and save bar (zero layout shift). Tokens only,
// pulse is motion-reduce safe (ShimmeringSkeleton), the frame is a busy status region with an sr-only label.

/** Busy status wrapper: aria-busy + sr-only "Loading" text. Pass the page's own max-width/gap classes. */
export function SkeletonFrame({ className, label = "Loading", children }: { className?: string; label?: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" className={cn("flex min-w-0 flex-col", className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** FormSectionCard shape: bordered header (title + description) then `fields` label+control pairs (p-5, gap-4). */
export function SkeletonSectionCard({ fields = 3, columns = 1, className }: { fields?: number; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("rounded-lg border bg-card shadow-xs", className)}>
      <div className="space-y-2 border-b px-5 py-4">
        <ShimmeringSkeleton className="h-5 w-40" />
        <ShimmeringSkeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className={cn("grid gap-4 p-5", columns === 2 && "sm:grid-cols-2", columns === 3 && "sm:grid-cols-3")}>
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2">
            <ShimmeringSkeleton className="h-3.5 w-28" />
            <ShimmeringSkeleton className="h-9 w-full rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** StickySaveBar shape: status text on the left, Discard + Save on the right. */
export function SkeletonSaveBar() {
  return (
    <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 shadow-md">
      <ShimmeringSkeleton className="h-4 w-40" />
      <div className="flex items-center gap-2">
        <ShimmeringSkeleton className="h-11 w-20 rounded-md" />
        <ShimmeringSkeleton className="h-11 w-32 rounded-md" />
      </div>
    </div>
  );
}

/** Tab strip (SettingsTabs / DosageTabs): `count` equal tabs in a bordered rail. */
export function SkeletonTabs({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("flex h-11 w-full gap-2 rounded-lg border bg-muted/40 p-1 sm:h-10 sm:w-[28rem]", className)}>
      {Array.from({ length: count }).map((_, i) => (
        <ShimmeringSkeleton key={i} className="h-full flex-1 rounded-md" />
      ))}
    </div>
  );
}

/** Sticky "Live preview" aside used by the storefront / dashboard theme editors. */
export function SkeletonPreviewAside({ className }: { className?: string }) {
  return (
    <aside aria-hidden="true" className={cn("order-first lg:order-last lg:col-span-1", className)}>
      <div className="rounded-lg border bg-card p-4 shadow-sm">
        <ShimmeringSkeleton className="mb-3 h-3 w-20" />
        <div className="overflow-hidden rounded-lg border">
          <div className="flex h-12 items-center gap-3 border-b px-3">
            <ShimmeringSkeleton className="size-7 shrink-0 rounded" />
            <ShimmeringSkeleton className="h-3 w-14" />
            <ShimmeringSkeleton className="h-3 w-16" />
          </div>
          <div className="space-y-4 p-4">
            <ShimmeringSkeleton className="h-6 w-4/5" />
            <ShimmeringSkeleton className="h-9 w-24 rounded-md" />
          </div>
        </div>
        <ShimmeringSkeleton className="mt-3 h-3 w-full" />
      </div>
    </aside>
  );
}

/** Settings hub frame: breadcrumb (3 levels) + title + tab rail, then the page-specific body. */
export function SettingsLoadingFrame({ tabs = 4, label, children }: { tabs?: number; label?: string; children: ReactNode }) {
  return (
    <SkeletonFrame label={label} className="mx-auto w-full max-w-6xl gap-5">
      <PageHeaderSkeleton hasBreadcrumbs hasActions={false} className="pb-0" />
      <SkeletonTabs count={tabs} />
      <div>{children}</div>
    </SkeletonFrame>
  );
}

/** Dosage hub tab strip: three equal tabs (Crops, Products, Severity). */
export function SkeletonDosageTabs() {
  return (
    <div aria-hidden="true" className="grid grid-cols-3 gap-2">
      {Array.from({ length: 3 }).map((_, i) => (
        <ShimmeringSkeleton key={i} className="h-11 rounded-lg" />
      ))}
    </div>
  );
}

/** Filter-chip row (FilterChips): `count` pill placeholders. */
export function SkeletonChipRow({ count = 4 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-2">
      {Array.from({ length: count }).map((_, i) => (
        <ShimmeringSkeleton key={i} className="h-8 w-20 rounded-full" />
      ))}
    </div>
  );
}

/** Search field + sort/filter control row above a list. */
export function SkeletonSearchRow() {
  return (
    <div aria-hidden="true" className="flex items-center justify-between gap-4">
      <ShimmeringSkeleton className="h-9 w-64 max-w-full rounded-lg" />
      <ShimmeringSkeleton className="h-9 w-32 rounded-lg" />
    </div>
  );
}

/** UrlPagination footer: "1-25 of N" on the left, Previous / Next on the right. */
export function SkeletonPaginationBar() {
  return (
    <div aria-hidden="true" className="flex items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3">
      <ShimmeringSkeleton className="h-4 w-32" />
      <div className="flex items-center gap-2">
        <ShimmeringSkeleton className="h-9 w-20 rounded-md" />
        <ShimmeringSkeleton className="h-9 w-20 rounded-md" />
      </div>
    </div>
  );
}
