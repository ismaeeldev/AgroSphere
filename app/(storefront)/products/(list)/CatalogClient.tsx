"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Search, ChevronLeft, ChevronRight, SearchX, PackageSearch, X } from "lucide-react";
import { StorefrontSelect } from "@/components/storefront/ui/StorefrontSelect";
import Image from "next/image";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { CompareTray } from "@/components/storefront/catalog/Compare";
import { ProductCard } from "@/components/storefront/catalog/ProductCard";
import type { CatalogCategory, CatalogProduct } from "@/lib/storefront/catalog";
import { buildCatalogHref, CATALOG_SORTS, type CatalogSort } from "@/lib/storefront/catalog-url";

// Module 7.3 — the catalog page's interactive shell. Markup (header, chip row, expanding search,
// grid, skeleton, pagination) is the pre-migration page's; what changed is the data flow:
//  - it holds NO product list of its own — every product comes from the server's paginated query;
//  - search, category and page live in the URL (?q=&category=&page=). Changing any of them
//    navigates, which re-runs the Server Component's DB query; while that's in flight the grid
//    shows the original skeleton (useTransition's isPending) instead of stale results;
//  - search is debounced so typing doesn't fire a query per keystroke.

const SEARCH_DEBOUNCE_MS = 350;
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

type Props = {
  /** Module 12.5: product ids on this page the signed-in customer has saved. */
  savedIds?: string[];
  products: CatalogProduct[];
  categories: CatalogCategory[];
  total: number;
  page: number;
  totalPages: number;
  q: string;
  categoryId: string | null;
  sort?: CatalogSort;
  inStock?: boolean;
  minPrice?: number | null;
  maxPrice?: number | null;
  facets?: { categoryCounts: Record<string, number>; inStockCount: number; priceMin: number | null; priceMax: number | null };
  fuzzy?: boolean;
  filterActive: boolean;
  /** Live bundles (Standard+). When > 0 a link to /bundles is shown under the page banner. */
  bundleCount?: number;
  /** 17.10 10.3a: the tenant's published page-header copy (built-in text when absent) and the edit-mode attributes (absent for visitors). */
  header?: { headline?: string | null; subheadline?: string | null; blockAttrs?: Record<string, string>; titleAttrs?: Record<string, string>; introAttrs?: Record<string, string> };
};

/** 1 … 4 5 6 … 12 — keeps the control from overflowing a phone once a catalog has many pages. */
function pageWindow(page: number, totalPages: number): (number | "gap")[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set([1, totalPages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= totalPages));
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

export function CatalogClient({ savedIds = [], products, categories, total, page, totalPages, q, categoryId, sort = "new", inStock = false, minPrice = null, maxPrice = null, facets, fuzzy = false, filterActive, bundleCount = 0, header }: Props) {
  const router = useRouter();
  // SF1: filters are server-driven; offline they cannot load, so say so instead of silently doing nothing.
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const savedSet = new Set(savedIds);
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState(q);
  const [isSearchOpen, setIsSearchOpen] = useState(q.length > 0);
  // The last q this component itself pushed to the URL. When the URL's q PROP changes to something
  // ELSE (browser Back/Forward), the input is re-synced to it — adjusted during render (React's
  // documented pattern), not in an effect. The comparison is keyed on a change of the q prop
  // (prevQ), NOT on q !== syncedQ: the navigation runs in a transition, so q still holds the OLD
  // value for a render after setSyncedQ(new) — comparing those would wipe the farmer's typed text
  // (or undo Clear) until the server responded, then restore it (a visible flicker).
  const [syncedQ, setSyncedQ] = useState(q);
  const [prevQ, setPrevQ] = useState(q);
  if (q !== prevQ) {
    setPrevQ(q);
    if (q !== syncedQ) {
      setSyncedQ(q);
      setSearch(q);
      if (q) setIsSearchOpen(true);
    }
  }
  // SF-A CLS: the results keep the tallest height seen for this filter/width, so a shorter page (or a narrower result set) never
  // pulls the pagination and footer up and the next, taller one pushes them back down.
  const gridRef = useRef<HTMLDivElement>(null);
  const reserveRef = useRef({ sig: "", h: 0 });
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const sig = [q, categoryId, sort, inStock, minPrice, maxPrice, window.innerWidth].join("|");
    if (reserveRef.current.sig !== sig) reserveRef.current = { sig, h: 0 };
    // Floor of 0.9 viewport keeps the footer out of view for any result size (a filter change cannot pull it into view);
    // within one filter the tallest page seen is kept so paging never moves the pagination.
    el.style.minHeight = `${Math.max(reserveRef.current.h, Math.round(window.innerHeight * 0.9))}px`;
    reserveRef.current.h = Math.max(reserveRef.current.h, el.offsetHeight);
  });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  function navigate(next: { q?: string; category?: string | null; page?: number; sort?: CatalogSort; inStock?: boolean; minPrice?: number | null; maxPrice?: number | null }, opts: { replace?: boolean; scroll?: boolean } = {}) {
    const href = buildCatalogHref({
      q: next.q ?? q,
      category: next.category !== undefined ? next.category : categoryId,
      page: next.page ?? 1,
      sort: next.sort ?? sort,
      inStock: next.inStock ?? inStock,
      minPrice: next.minPrice !== undefined ? next.minPrice : minPrice,
      maxPrice: next.maxPrice !== undefined ? next.maxPrice : maxPrice,
    });
    startTransition(() => {
      if (opts.replace) router.replace(href, { scroll: opts.scroll ?? false });
      else router.push(href, { scroll: opts.scroll ?? false });
    });
  }

  function onSearchChange(value: string) {
    setSearch(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const trimmed = value.trim();
      if (trimmed === q) return;
      setSyncedQ(trimmed);
      // replace, not push: one history entry per search, not one per debounced keystroke.
      navigate({ q: trimmed, page: 1 }, { replace: true });
    }, SEARCH_DEBOUNCE_MS);
  }

  function clearSearch() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearch("");
    setIsSearchOpen(false);
    if (q) {
      setSyncedQ("");
      navigate({ q: "", page: 1 }, { replace: true });
    }
  }

  function clearFilters() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearch("");
    setSyncedQ("");
    setIsSearchOpen(false);
    startTransition(() => router.push("/products", { scroll: false }));
  }

  const chips: { id: string | null; label: string }[] = [{ id: null, label: "All" }, ...categories.map((c) => ({ id: c.id, label: c.name }))];

  return (
    <div className="relative min-h-svh overflow-x-clip bg-muted pb-20 pt-28">
      {/* ... backgrounds ... */}
      <div className="pointer-events-none absolute -left-[10%] -top-24 h-[32rem] w-[40vw] rounded-full bg-secondary/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-[10%] top-[24rem] h-[28rem] w-[36vw] rounded-full bg-primary/5 blur-3xl" />

      <Container>
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          {...header?.blockAttrs}
          className="relative isolate mb-6 overflow-hidden rounded-[2rem] bg-primary-glass px-6 py-8 text-center shadow-[0_30px_70px_-34px_rgba(17,59,19,0.7)] sm:px-12 sm:py-10"
        >
          <Image src="/images/storefront/hero-sprayers.webp" alt="" aria-hidden="true" fill priority sizes="(min-width: 1280px) 1216px, 100vw" quality={60} className="-z-10 object-cover object-center opacity-50" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-primary-glass/70 via-primary-glass/55 to-primary-glass/85" />
          <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -left-16 -top-16 -z-10 h-64 w-64 rounded-full bg-secondary/30 blur-3xl" />
          <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-white backdrop-blur">
            {total} {total === 1 ? "product" : "products"}{categoryId ? " in this category" : " in the store"}
          </span>
          <h1 {...header?.titleAttrs} className="mx-auto mb-2 max-w-3xl text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            {header?.headline ?? <>Our Crop Protection <span className="text-white underline decoration-secondary decoration-4 underline-offset-8">Products</span></>}
          </h1>
          <p {...header?.introAttrs} className="mx-auto max-w-2xl text-base leading-relaxed text-white">
            {header?.subheadline ?? "Explore our full catalog of premium, certified solutions designed to maximize yield and protect your farm."}
          </p>
        </motion.div>
        {bundleCount > 0 && (
          <p className="mb-4 text-center text-sm text-muted-foreground">
            Looking for a ready-made set?{" "}
            <Link href="/bundles" className={`inline-flex min-h-11 items-center font-medium text-primary-ink underline underline-offset-4 hover:no-underline rounded-sm ${FOCUS_RING}`}>
              See {bundleCount === 1 ? "our crop protection bundle" : `our ${bundleCount} crop protection bundles`}
            </Link>
          </p>
        )}
      </Container>

      <div className="sticky top-[4.5rem] z-40 mb-6 w-full bg-muted/85 py-3 backdrop-blur-md">
        <Container>
          <div className="flex flex-col-reverse md:flex-row md:items-center justify-between gap-4">
            <div className="flex-1 overflow-x-auto p-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <div className="flex items-center gap-2" role="group" aria-label="Filter by category">
                {chips.map((chip) => {
                  const active = chip.id === categoryId;
                  return (
                    <button
                      key={chip.id ?? "all"}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        if (active) return;
                        // Flush a pending (debounced) search into this navigation; otherwise the
                        // timer would later fire with this render's stale categoryId and revert
                        // the chip the farmer just picked.
                        if (debounceRef.current) {
                          clearTimeout(debounceRef.current);
                          debounceRef.current = null;
                          const trimmed = search.trim();
                          setSyncedQ(trimmed);
                          navigate({ q: trimmed, category: chip.id, page: 1 });
                          return;
                        }
                        navigate({ category: chip.id, page: 1 });
                      }}
                      className={`
 px-5 h-11 rounded-full text-sm font-semibold whitespace-nowrap transition-all duration-300 ${FOCUS_RING}
 ${active
 ?"bg-primary text-primary-foreground shadow-md"
 :"bg-card text-muted-foreground border border-border hover:border-[color:var(--secondary)]/50 hover:bg-[color:var(--secondary)]/5 hover:text-[color:var(--primary-mid)] shadow-sm"
 }
`}
                    >
                      {chip.label}
                      {facets && <span className={`ml-1.5 inline-block min-w-[2ch] text-center text-xs font-medium tabular-nums ${fuzzy ? "invisible " : ""}${active ? "opacity-80" : "text-muted-foreground"}`}>{chip.id === null ? Object.values(facets.categoryCounts).reduce((a, b) => a + b, 0) : (facets.categoryCounts[chip.id] ?? 0)}</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end self-end md:self-auto w-full md:w-auto">
              {/* Width animates via CSS (not a window.innerWidth read during render, which now
                  that this page is server-rendered would mismatch on hydration). */}
              <div
                className={`relative h-11 flex items-center justify-end transition-[width] duration-300 ease-out ${isSearchOpen ? "w-full md:w-[300px]" : "w-11"}`}
              >
                <div
                  className={`flex items-center absolute right-0 h-[46px] bg-card rounded-full border transition-colors duration-300 overflow-hidden shadow-sm focus-within:ring-2 focus-within:ring-ring ${isSearchOpen ?"w-full border-[color:var(--secondary)]":"w-[46px] border-border hover:border-[color:var(--secondary)]/50"}`}
                >
                  {isSearchOpen ? (
                    <Search className="absolute left-3 w-4 h-4 text-[color:var(--secondary)] pointer-events-none" aria-hidden="true" />
                  ) : (
                    <button
                      type="button"
                      aria-label="Search products"
                      onClick={() => {
                        setIsSearchOpen(true);
                        requestAnimationFrame(() => inputRef.current?.focus());
                      }}
                      className="absolute inset-0 flex items-center justify-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Search className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <input
                    ref={inputRef}
                    type="search"
                    aria-label="Search products"
                    placeholder="Search products..."
                    value={search}
                    tabIndex={isSearchOpen ? 0 : -1}
                    onChange={(e) => onSearchChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") clearSearch();
                    }}
                    onBlur={() => {
                      if (!search) setIsSearchOpen(false);
                    }}
                    className={`h-full w-full pl-9 pr-9 bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring rounded-full text-sm text-foreground transition-opacity duration-300 [&::-webkit-search-cancel-button]:hidden ${isSearchOpen ?"opacity-100 pointer-events-auto":"opacity-0 pointer-events-none"}`}
                  />
                  {isSearchOpen && search && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={clearSearch}
                      className="absolute right-1 h-8 max-md:min-h-11 max-md:min-w-11 w-8 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </Container>
      </div>

      <Container>
        {!online && (
          <p role="alert" data-testid="offline-hint" className="mb-4 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm font-medium text-warning-ink">
            You are offline. Search, filters and sorting need a connection and will work again when you are back online.
          </p>
        )}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="flex min-h-11 w-full flex-wrap items-center text-sm text-muted-foreground md:w-auto" data-testid="catalog-result-count">
            {total} {total === 1 ? "product" : "products"}
            {filterActive && (
              <button type="button" onClick={clearFilters} className={`ml-3 inline-flex min-h-11 items-center rounded-md font-medium text-primary-ink underline underline-offset-4 hover:no-underline ${FOCUS_RING}`}>
                Clear all filters
              </button>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-pressed={inStock}
              onClick={() => navigate({ inStock: !inStock, page: 1 })}
              className={`h-11 rounded-full border px-4 text-sm font-semibold transition-colors ${FOCUS_RING} ${inStock ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-primary-ink"}`}
            >
              In stock only{facets && <span className={`ml-1 inline-block min-w-[5ch] text-left tabular-nums ${fuzzy ? "invisible" : ""}`}>({facets.inStockCount})</span>}
            </button>
            {facets && facets.priceMin !== null && facets.priceMax !== null && facets.priceMax > facets.priceMin && (
              <form
                className="flex w-full items-center gap-2 text-sm text-muted-foreground md:w-auto"
                aria-label="Filter by price"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  const num = (k: string) => {
                    const v = String(fd.get(k) ?? "").trim();
                    return /^\d{1,9}(\.\d{1,2})?$/.test(v) ? Number(v) : null;
                  };
                  navigate({ minPrice: num("min"), maxPrice: num("max"), page: 1 });
                }}
              >
                <span className="font-medium text-foreground" aria-hidden="true">Price</span>
                <label className="sr-only" htmlFor="price-min">Minimum price</label>
                <input id="price-min" name="min" type="number" inputMode="decimal" min={0} step="any" placeholder={String(facets.priceMin)} defaultValue={minPrice ?? ""} key={`min-${minPrice}`} className={`h-11 w-full min-w-0 max-md:flex-1 md:w-20 rounded-full border border-border bg-card px-3 text-sm text-foreground max-md:min-h-11 ${FOCUS_RING}`} />
                <span aria-hidden="true">to</span>
                <label className="sr-only" htmlFor="price-max">Maximum price</label>
                <input id="price-max" name="max" type="number" inputMode="decimal" min={0} step="any" placeholder={String(facets.priceMax)} defaultValue={maxPrice ?? ""} key={`max-${maxPrice}`} className={`h-11 w-full min-w-0 max-md:flex-1 md:w-20 rounded-full border border-border bg-card px-3 text-sm text-foreground max-md:min-h-11 ${FOCUS_RING}`} />
                <button type="submit" className={`h-11 rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground hover:text-primary-ink ${FOCUS_RING}`}>Apply</button>
              </form>
            )}
            <label className="flex items-center gap-2.5 text-sm font-medium text-muted-foreground">
              <span>Sort by</span>
              <StorefrontSelect
                ariaLabel="Sort products"
                value={sort}
                onChange={(v) => navigate({ sort: v as CatalogSort, page: 1 })}
                options={CATALOG_SORTS.map((s) => ({ value: s, label: ({ new: "Newest", price_asc: "Price: low to high", price_desc: "Price: high to low", name: "Name A to Z" } as Record<string, string>)[s] }))}
                className="min-w-[13rem]"
              />
            </label>
          </div>
        </div>

        {fuzzy && (
          <p className="mb-4 text-sm text-muted-foreground" data-testid="fuzzy-note">
            No exact match for “{q}”. Showing the closest products.
          </p>
        )}

        {/* Result count for screen readers (and a quiet visual one). */}
        <p className="sr-only" aria-live="polite">
          {isPending ? "Loading products" : `${total} product${total === 1 ? "" : "s"} found`}
        </p>

        {/* SF-A: results stay mounted while the next page loads (dimmed, aria-busy) instead of swapping to a skeleton: the grid and
            the pagination keep their size, so changing page, sort or filter shifts nothing (CLS 0). */}
        {products.length === 0 ? (
          /* TWO DISTINCT EMPTY STATES: chosen by whether a search/filter is ACTIVE, never by the
             count alone: a store WITH products but an over-narrow filter must never be told the
             store has no products. */
          <div key={filterActive ? "empty-filtered" : "empty-catalog"} ref={gridRef} aria-busy={isPending}>
            {filterActive ? (
              <EmptyState
                icon={SearchX}
                title="No products match your search"
                description="Try a different search term or category"
                action={{ label: "Clear filters", onClick: clearFilters }}
              />
            ) : (
              <EmptyState
                icon={PackageSearch}
                title="No products available yet"
                description="This store hasn't added any products yet — check back soon"
              />
            )}
          </div>
        ) : (
          <div
            // Keyed by the result set: a re-sort or new search REPLACES the grid instead of moving the old cards (moved nodes count as layout shift).
            key={products.map((p) => p.id).join(",")}
            ref={gridRef}
            aria-busy={isPending}
            data-testid="catalog-grid"
            className={`grid grid-cols-1 gap-6 transition-opacity duration-200 motion-reduce:transition-none sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${isPending ? "pointer-events-none opacity-60" : "opacity-100"}`}
          >
            {products.map((product, index) => (
              <motion.div
                key={product.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: Math.min(index, 7) * 0.04 }}
                whileHover={{ y: -4 }}
                className="h-full"
              >
                <ProductCard product={product} initialSaved={savedSet.has(product.id)} priority={index < 4} />
              </motion.div>
            ))}
          </div>
        )}

        {/* ── PAGINATION ── */}
        {totalPages > 1 && products.length > 0 && (
          <nav aria-label="Pagination" className="mt-14 mb-8 flex flex-wrap items-center justify-center gap-2 max-sm:min-h-24">
            {/* Prev */}
            <button
              type="button"
              aria-label="Previous page"
              onClick={() => { if (!isPending) navigate({ page: page - 1 }, { scroll: true }); }}
              // aria-disabled (not disabled) while a page loads: a disabled button drops keyboard focus to <body>.
              disabled={page === 1}
              aria-disabled={page === 1 || isPending ? true : undefined}
              className={`size-11 rounded-full flex items-center justify-center border border-border bg-card text-muted-foreground hover:bg-muted hover:text-primary-ink disabled:opacity-40 disabled:pointer-events-none transition-colors ${FOCUS_RING}`}
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Page Numbers */}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {pageWindow(page, totalPages).map((p, i) =>
                p === "gap" ? (
                  <span key={`gap-${i}`} className="w-6 text-center text-muted-foreground" aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    aria-label={`Page ${p}`}
                    aria-current={page === p ? "page" : undefined}
                    onClick={() => {
                      if (p !== page && !isPending) navigate({ page: p }, { scroll: true });
                    }}
                    className={`
 size-11 rounded-full text-sm font-bold transition-all duration-300 ${FOCUS_RING}
 ${page === p
 ?"bg-[color:var(--primary)] text-primary-foreground shadow-md shadow-[color:var(--primary)]/20"
 :"bg-card border border-border text-muted-foreground hover:border-[color:var(--secondary)] hover:text-primary-ink"
 }
`}
                  >
                    {p}
                  </button>
                )
              )}
            </div>

            {/* Next */}
            <button
              type="button"
              aria-label="Next page"
              onClick={() => { if (!isPending) navigate({ page: page + 1 }, { scroll: true }); }}
              disabled={page === totalPages}
              aria-disabled={page === totalPages || isPending ? true : undefined}
              className={`size-11 rounded-full flex items-center justify-center border border-border bg-card text-muted-foreground hover:bg-muted hover:text-primary-ink disabled:opacity-40 disabled:pointer-events-none transition-colors ${FOCUS_RING}`}
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </nav>
        )}
      </Container>
      <CompareTray />
    </div>
  );
}
