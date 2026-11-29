"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Printer, Share2, Check } from "lucide-react";
import { clearRecentViewed } from "@/lib/storefront/recently-viewed";

// SF1 gap work: share, print-friendly safety sheet and a localStorage "recently viewed" strip.
// localStorage is a per-viewer convenience only (every access is guarded); entries carry no PII.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const KEY = "sf.recentlyViewed.v1";
const MAX = 6;

type Recent = { id: string; name: string };

function readRecent(): Recent[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((r): r is Recent => typeof r?.id === "string" && typeof r?.name === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function ShareAndPrint({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* user cancelled or clipboard blocked: nothing to do */
    }
  }
  const btn = `inline-flex h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold text-muted-foreground transition-colors hover:text-primary-ink print:hidden ${FOCUS_RING}`;
  return (
    <div className="mb-8 flex flex-wrap gap-2 print:hidden">
      <button type="button" onClick={share} className={btn}>
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
        {copied ? "Link copied" : "Share"}
      </button>
      <button type="button" onClick={() => window.print()} className={btn}>
        <Printer className="h-4 w-4" aria-hidden="true" />
        Print safety sheet
      </button>
      <span role="status" className="sr-only">{copied ? "Link copied to clipboard" : ""}</span>
    </div>
  );
}

export function RecentlyViewed({ currentId, currentName }: { currentId: string; currentName: string }) {
  const [items, setItems] = useState<Recent[]>([]);
  useEffect(() => {
    const prev = readRecent();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage (external system) after mount
    setItems(prev.filter((r) => r.id !== currentId).slice(0, 4));
    try {
      window.localStorage.setItem(KEY, JSON.stringify([{ id: currentId, name: currentName }, ...prev.filter((r) => r.id !== currentId)].slice(0, MAX)));
    } catch {
      /* private mode: skip */
    }
  }, [currentId, currentName]);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="recent-heading" className="bg-muted py-10 print:hidden">
      <div className="mx-auto max-w-7xl px-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id="recent-heading" className="text-xl font-bold text-foreground">Recently viewed</h2>
          <button type="button" onClick={() => { clearRecentViewed(window.localStorage); setItems([]); }} className={`inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-muted-foreground underline hover:text-primary-ink ${FOCUS_RING}`}>
            Clear
          </button>
        </div>
        <ul className="flex flex-wrap gap-2">
          {items.map((r) => (
            <li key={r.id}>
              <Link href={`/products/${r.id}`} className={`inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:text-primary-ink ${FOCUS_RING}`}>
                {r.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Breadcrumbs({ category, categoryId, name }: { category: string; categoryId?: string; name: string }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground print:hidden">
      <ol className="flex flex-wrap items-center gap-1.5">
        <li><Link href="/" className={`rounded ${FOCUS_RING} hover:text-primary-ink`}>Home</Link></li>
        <li aria-hidden="true">/</li>
        <li><Link href="/products" className={`rounded ${FOCUS_RING} hover:text-primary-ink`}>Products</Link></li>
        <li aria-hidden="true">/</li>
        {categoryId && (
          <>
            <li><Link href={`/products?category=${encodeURIComponent(categoryId)}`} className={`rounded ${FOCUS_RING} hover:text-primary-ink`}>{category}</Link></li>
            <li aria-hidden="true">/</li>
          </>
        )}
        <li className="text-foreground" aria-current="page">{name}</li>
      </ol>
    </nav>
  );
}
