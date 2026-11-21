"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Search, Tag } from "lucide-react";
import { suggestProductsAction, type SuggestProduct } from "@/app/(storefront)/chrome-actions";
import { cn } from "@/lib/utils";

// SF-C instant search (replaces the bare form in the navbar overlay). Empty query: recent searches (this browser only, localStorage, wrapped in
// try/catch) + the store's categories. 2+ characters: matching categories (client filter) and products (server action, debounced 220 ms, same query
// and typo tolerance as /products). Combobox keyboard model: ArrowUp/Down moves the active option, Enter opens it (or runs the plain search),
// Escape is handled by the navbar. The panel has a FIXED min-height so results arriving never resize the overlay.
const RECENT_KEY = "sf-recent-searches";
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
function saveRecent(q: string) {
  try {
    const next = [q, ...readRecent().filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable (private window): recents are a convenience only */
  }
}

type Option = { key: string; href: string; label: string; sub?: string; image?: string | null; icon: "recent" | "category" | "product" | "search" };

export function InstantSearch({ categories, onNavigate }: { categories: { id: string; name: string }[]; onNavigate: () => void }) {
  const router = useRouter();
  const uid = useId();
  const [q, setQ] = useState("");
  const [products, setProducts] = useState<SuggestProduct[]>([]);
  const [active, setActive] = useState(-1);
  // The dialog only mounts after a click, so reading storage in the initialiser is client-only.
  const [recent] = useState<string[]>(() => (typeof window === "undefined" ? [] : readRecent()));
  const seq = useRef(0);
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      void suggestProductsAction(term).then((r) => {
        if (mine === seq.current) setProducts(r);
      });
    }, 220);
    return () => clearTimeout(t);
  }, [term]);

  const searchHref = (s: string) => `/products?q=${encodeURIComponent(s)}`;
  const catHref = (id: string) => `/products?category=${encodeURIComponent(id)}`;
  const options: Option[] = [];
  if (term.length < 2) {
    for (const r of recent) options.push({ key: `r-${r}`, href: searchHref(r), label: r, icon: "recent" });
    for (const c of categories.slice(0, 6)) options.push({ key: `c-${c.id}`, href: catHref(c.id), label: c.name, sub: "Category", icon: "category" });
  } else {
    const lower = term.toLowerCase();
    for (const c of categories.filter((c) => c.name.toLowerCase().includes(lower)).slice(0, 3)) options.push({ key: `c-${c.id}`, href: catHref(c.id), label: c.name, sub: "Category", icon: "category" });
    for (const p of products) options.push({ key: `p-${p.id}`, href: `/products/${p.id}`, label: p.name, sub: `${p.categoryName} - ${p.priceLabel}`, image: p.image, icon: "product" });
    options.push({ key: "all", href: searchHref(term), label: `Search all products for "${term}"`, icon: "search" });
  }
  const shownActive = Math.min(active, options.length - 1);

  function go(o: Option) {
    if (o.icon === "recent") saveRecent(o.label);
    else if (o.icon === "search") saveRecent(term);
    onNavigate();
    router.push(o.href);
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = options.length;
      if (n) setActive((a) => (e.key === "ArrowDown" ? (a + 1) % n : (a - 1 + n) % n));
    }
  }
  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const opt = options[shownActive];
    if (opt) return go(opt);
    if (term) {
      saveRecent(term);
      onNavigate();
      router.push(searchHref(term));
    }
  }

  return (
    <div className="w-full max-w-2xl">
      <form role="search" onSubmit={onSubmit} className="flex w-full items-center gap-3 rounded-full bg-card p-2 pl-6 text-foreground shadow-2xl ring-1 ring-border focus-within:ring-2 focus-within:ring-ring">
        <Search className="h-5 w-5 shrink-0 text-primary-ink" aria-hidden="true" />
        <input
          autoFocus
          type="search"
          name="q"
          maxLength={100}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(-1);
            if (e.target.value.trim().length < 2) setProducts([]);
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded="true"
          aria-controls={`${uid}-list`}
          aria-activedescendant={shownActive >= 0 ? `${uid}-o${shownActive}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Search products, e.g. insecticide"
          aria-label="Search products"
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none focus-visible:ring-2 focus-visible:ring-transparent [&::-webkit-search-cancel-button]:appearance-none placeholder:text-muted-foreground"
        />
        <button type="submit" className={cn("btn-shimmer h-12 shrink-0 rounded-full bg-primary px-7 text-sm font-semibold text-primary-foreground", FOCUS_RING)}>
          Search
        </button>
      </form>
      <div className="mt-3 min-h-[15rem] overflow-hidden rounded-3xl bg-card text-foreground shadow-2xl ring-1 ring-border">
        <p className="px-5 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{term.length < 2 ? (recent.length ? "Recent searches and categories" : "Browse categories") : "Suggestions"}</p>
        <ul id={`${uid}-list`} role="listbox" aria-label="Search suggestions" className="max-h-[50dvh] overflow-y-auto pb-2">
          {options.map((o, i) => (
            <li key={o.key} id={`${uid}-o${i}`} role="option" aria-selected={i === shownActive}>
              <button type="button" tabIndex={-1} onMouseEnter={() => setActive(i)} onClick={() => go(o)} className={cn("flex min-h-12 w-full items-center gap-3 px-5 py-2 text-left text-sm", i === shownActive && "bg-muted")}>
                {o.icon === "product" && o.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- tenant product images are remote
                  <img src={o.image} alt="" width={40} height={40} className="size-10 shrink-0 rounded-lg bg-muted object-cover" />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-ink">
                    {o.icon === "recent" ? <Clock className="size-4" aria-hidden="true" /> : o.icon === "category" ? <Tag className="size-4" aria-hidden="true" /> : <Search className="size-4" aria-hidden="true" />}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{o.label}</span>
                  {o.sub && <span className="block truncate text-xs text-muted-foreground">{o.sub}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
