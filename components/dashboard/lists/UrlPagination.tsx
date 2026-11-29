"use client";

import { createContext, useContext, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { PAGE_SIZES, MAX_PAGE_SIZE, clampPage, parsePageParams, rangeText } from "@/lib/list-pagination";

// Server-side pagination whose state lives in the URL (?page=&pageSize=), so it survives refresh, back/forward and
// sharing. Navigation runs inside a transition: the PREVIOUS rows stay on screen (dimmed, aria-busy) until the next
// page arrives, so a page change never blanks the list. Page sizes are capped at 100 (14.8 query caps).

export { PAGE_SIZES, MAX_PAGE_SIZE, clampPage, parsePageParams, rangeText };

const PendingContext = createContext(false);

/** Wraps the list so it dims while the next page loads. Place the table AND <UrlPagination> inside. */
export function PaginatedRegion({ children, className }: { children: (api: { pending: boolean; start: (fn: () => void) => void }) => ReactNode; className?: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <PendingContext.Provider value={pending}>
      <div aria-busy={pending || undefined} className={cn("transition-opacity duration-150 motion-reduce:transition-none", pending && "opacity-60", className)}>
        {children({ pending, start: startTransition })}
      </div>
    </PendingContext.Provider>
  );
}

const BTN =
  "inline-flex min-h-11 min-w-11 items-center justify-center bg-background text-foreground outline-none transition-colors duration-150 hover:bg-primary-ink/10 hover:text-primary-ink focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:text-muted-foreground/60 motion-reduce:transition-none sm:min-h-9 sm:min-w-9";

export function PaginationView({
  page,
  pageSize,
  total,
  pending = false,
  loading = pending,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  pending?: boolean;
  /** Show the "Loading..." note. Defaults to `pending`; URL lists pass only the real fetch state so a settled transition can never leave it stale. */
  loading?: boolean;
  onPage: (p: number) => void;
  onPageSize: (s: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = clampPage(page, pageCount);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/25 px-4 py-3">
      <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
        {rangeText(current, pageSize, total)}
        {loading && <span className="ml-2">Loading...</span>}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Rows
          <NativeSelect value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className="w-[4.5rem]">
            {Array.from(new Set<number>([...PAGE_SIZES, pageSize])).sort((a, b) => a - b).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </NativeSelect>
        </label>
        <div className="inline-flex items-stretch divide-x overflow-hidden rounded-lg border shadow-xs">
        <button type="button" className={BTN} aria-label="First page" disabled={current <= 1 || pending} onClick={() => onPage(1)}>
          <ChevronFirst className="size-4" aria-hidden="true" />
        </button>
        <button type="button" className={BTN} aria-label="Previous page" disabled={current <= 1 || pending} onClick={() => onPage(current - 1)}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </button>
        <span className="inline-flex min-w-[6.5rem] items-center justify-center bg-muted/40 px-2 text-xs font-medium tabular-nums text-foreground">
          Page {current} of {pageCount}
        </span>
        <button type="button" className={BTN} aria-label="Next page" disabled={current >= pageCount || pending} onClick={() => onPage(current + 1)}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
        <button type="button" className={BTN} aria-label="Last page" disabled={current >= pageCount || pending} onClick={() => onPage(pageCount)}>
          <ChevronLast className="size-4" aria-hidden="true" />
        </button>
        </div>
      </div>
    </nav>
  );
}

/** URL-bound pagination: updates ?page / ?pageSize with router.replace inside a transition. */
export function UrlPagination({ total, page, pageSize, busy = false }: { total: number; page: number; pageSize: number; /** Parent is fetching the new page (client-fetched lists). */ busy?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const go = (next: { page?: number; pageSize?: number }) => {
    const q = new URLSearchParams(sp?.toString() ?? "");
    if (next.pageSize !== undefined) {
      q.set("pageSize", String(Math.min(next.pageSize, MAX_PAGE_SIZE)));
      q.set("page", "1");
    }
    if (next.page !== undefined) q.set("page", String(next.page));
    startTransition(() => router.replace(`${pathname}?${q.toString()}`, { scroll: false }));
  };
  return <PaginationView page={page} pageSize={pageSize} total={total} pending={pending || busy} loading={busy} onPage={(p) => go({ page: p })} onPageSize={(s) => go({ pageSize: s })} />;
}

export function usePaginationPending(): boolean {
  return useContext(PendingContext);
}
