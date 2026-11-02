"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Search, ChevronLeft, ChevronRight, SearchX, PackageSearch, X } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { ProductCard } from "@/components/storefront/catalog/ProductCard";
import type { CatalogCategory, CatalogProduct } from "@/lib/storefront/catalog";
import { buildCatalogHref } from "@/lib/storefront/catalog-url";

// Module 7.3 — the catalog page's interactive shell. Markup (header, chip row, expanding search,
// grid, skeleton, pagination) is the pre-migration page's; what changed is the data flow:
//  - it holds NO product list of its own — every product comes from the server's paginated query;
//  - search, category and page live in the URL (?q=&category=&page=). Changing any of them
//    navigates, which re-runs the Server Component's DB query; while that's in flight the grid
//    shows the original skeleton (useTransition's isPending) instead of stale results;
//  - search is debounced so typing doesn't fire a query per keystroke.

const ITEMS_PER_PAGE = 8; // SRS 4.3.1 — mirrors lib/storefront/catalog.ts CATALOG_PAGE_SIZE (the server enforces it)
const SEARCH_DEBOUNCE_MS = 350;
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

type Props = {
  products: CatalogProduct[];
  categories: CatalogCategory[];
  total: number;
  page: number;
  totalPages: number;
  q: string;
  categoryId: string | null;
  filterActive: boolean;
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

export function CatalogClient({ products, categories, total, page, totalPages, q, categoryId, filterActive }: Props) {
  const router = useRouter();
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
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  function navigate(next: { q?: string; category?: string | null; page?: number }, opts: { replace?: boolean; scroll?: boolean } = {}) {
    const href = buildCatalogHref({
      q: next.q ?? q,
      category: next.category !== undefined ? next.category : categoryId,
      page: next.page ?? 1,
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
    <div className="min-h-screen bg-muted pt-28 pb-20">
      {/* ... backgrounds ... */}
      <div className="pointer-events-none absolute -left-[10%] -top-[10%] h-1/2 w-1/2 rounded-full bg-secondary/10 blur-3xl" />
      <div className="pointer-events-none absolute -right-[10%] top-[30%] h-[40%] w-[40%] rounded-full bg-primary/5 blur-3xl" />

      <Container>
        <div className="mb-10 text-center max-w-2xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <h1 className="text-4xl md:text-5xl font-extrabold text-foreground mb-4">
              Our Crop Protection <span className="text-primary">Products</span>
            </h1>
            <p className="text-muted-foreground text-lg">
              Explore our full catalog of premium, certified solutions designed to maximize yield and protect your farm.
            </p>
          </motion.div>
        </div>
      </Container>

      <div className="relative z-40 py-2 mb-10 w-full">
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
 px-5 h-10 max-md:min-h-11 rounded-full text-sm font-semibold whitespace-nowrap transition-all duration-300 ${FOCUS_RING}
 ${active
 ?"bg-gradient-to-r from-[color:var(--primary-mid)] to-[color:var(--secondary)] text-white shadow-[0_4px_12px_color-mix(in_srgb,var(--secondary)_40%,transparent)]"
 :"bg-card text-muted-foreground border border-border hover:border-[color:var(--secondary)]/50 hover:bg-[color:var(--secondary)]/5 hover:text-[color:var(--primary-mid)] shadow-sm"
 }
`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end self-end md:self-auto w-full md:w-auto">
              {/* Width animates via CSS (not a window.innerWidth read during render, which now
                  that this page is server-rendered would mismatch on hydration). */}
              <div
                className={`relative h-10 flex items-center justify-end transition-[width] duration-300 ease-out ${isSearchOpen ? "w-full md:w-[300px]" : "w-10"}`}
              >
                <div
                  className={`flex items-center absolute right-0 h-10 bg-card rounded-full border transition-colors duration-300 overflow-hidden shadow-sm focus-within:ring-2 focus-within:ring-ring ${isSearchOpen ?"w-full border-[color:var(--secondary)]":"w-10 border-border hover:border-[color:var(--secondary)]/50"}`}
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
                    className={`h-full w-full pl-9 pr-9 bg-transparent outline-none text-sm text-foreground transition-opacity duration-300 [&::-webkit-search-cancel-button]:hidden ${isSearchOpen ?"opacity-100 pointer-events-auto":"opacity-0 pointer-events-none"}`}
                  />
                  {isSearchOpen && search && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={clearSearch}
                      className="absolute right-1 h-8 max-md:min-h-11 w-8 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        {/* Result count for screen readers (and a quiet visual one). */}
        <p className="sr-only" aria-live="polite">
          {isPending ? "Loading products" : `${total} product${total === 1 ? "" : "s"} found`}
        </p>

        <AnimatePresence mode="wait">
          {isPending ? (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              aria-hidden="true"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
            >
              {[...Array(ITEMS_PER_PAGE)].map((_, i) => (
                <div key={i} className="h-[400px] rounded-2xl bg-card border border-border p-5 space-y-4 animate-pulse">
                  <div className="w-full h-40 bg-muted rounded-xl" />
                  <div className="h-6 w-3/4 bg-muted rounded" />
                  <div className="h-4 w-full bg-muted rounded" />
                  <div className="h-4 w-1/2 bg-muted rounded" />
                  <div className="mt-auto flex justify-between items-center">
                    <div className="h-8 w-20 bg-muted rounded" />
                    <div className="h-10 w-24 bg-muted rounded-full" />
                  </div>
                </div>
              ))}
            </motion.div>
          ) : products.length === 0 ? (
            /* TWO DISTINCT EMPTY STATES — chosen by whether a search/filter is ACTIVE, never by the
               count alone: a store WITH products but an over-narrow filter must never be told the
               store has no products. */
            <motion.div key={filterActive ? "empty-filtered" : "empty-catalog"} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}>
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
            </motion.div>
          ) : (
            /* GRID */
            <motion.div
              key={`grid-${page}-${q}-${categoryId ?? ""}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
            >
              {products.map((product, index) => (
                <motion.div
                  key={product.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: index * 0.05 }}
                  whileHover={{ y: -4 }}
                  className="h-full"
                >
                  <ProductCard product={product} />
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── PAGINATION ── */}
        {totalPages > 1 && !isPending && products.length > 0 && (
          <nav aria-label="Pagination" className="mt-14 mb-8 flex items-center justify-center gap-2">
            {/* Prev */}
            <button
              type="button"
              aria-label="Previous page"
              onClick={() => navigate({ page: page - 1 }, { scroll: true })}
              disabled={page === 1}
              className={`w-10 h-10 max-md:min-h-11 rounded-full flex items-center justify-center border border-border bg-card text-muted-foreground hover:bg-muted hover:text-[color:var(--primary)] disabled:opacity-40 disabled:pointer-events-none transition-colors ${FOCUS_RING}`}
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Page Numbers */}
            <div className="flex items-center gap-1.5">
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
                      if (p !== page) navigate({ page: p }, { scroll: true });
                    }}
                    className={`
 w-10 h-10 max-md:min-h-11 max-md:min-w-11 rounded-full text-sm font-bold transition-all duration-300 ${FOCUS_RING}
 ${page === p
 ?"bg-[color:var(--primary)] text-primary-foreground shadow-md shadow-[color:var(--primary)]/20"
 :"bg-card border border-border text-muted-foreground hover:border-[color:var(--secondary)] hover:text-[color:var(--primary)]"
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
              onClick={() => navigate({ page: page + 1 }, { scroll: true })}
              disabled={page === totalPages}
              className={`w-10 h-10 max-md:min-h-11 rounded-full flex items-center justify-center border border-border bg-card text-muted-foreground hover:bg-muted hover:text-[color:var(--primary)] disabled:opacity-40 disabled:pointer-events-none transition-colors ${FOCUS_RING}`}
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </nav>
        )}
      </Container>
    </div>
  );
}
