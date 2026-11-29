"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

// Real dashboard screenshots (showcase demo tenant, sample data) in one browser frame. Auto-rotates every 5 s, pauses on hover/focus
// and for reduced-motion visitors; the tabs always work. All images stack in one grid cell at the same aspect ratio, so switching never
// shifts the layout. Only the first image is eager; the others load lazily.
const SHOTS = [
  { id: "dashboard", label: "Dashboard", path: "", src: "/images/marketing/real/d_home.webp", alt: "The AgroSphere owner dashboard: revenue this month, open orders, low-stock products and a 30-day revenue chart." },
  { id: "finance", label: "Finance", path: "finance", src: "/images/marketing/hero-finance2.webp", alt: "The AgroSphere finance dashboard: revenue, order count, average order value, Stripe fees and net payout." },
  { id: "products", label: "Products", path: "products", src: "/images/marketing/real/d_products.webp", alt: "The AgroSphere product catalogue: stock levels, prices and status for every product." },
  { id: "analytics", label: "Analytics", path: "analytics", src: "/images/marketing/real/d_analytics.webp", alt: "AgroSphere advanced analytics: cohort retention by signup month." },
] as const;

export function HeroShots({ host }: { host: string }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  useEffect(() => { setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    if (paused || reduced) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % SHOTS.length), 5000);
    return () => window.clearInterval(id);
  }, [paused, reduced]);
  const cur = SHOTS[i];
  return (
    <figure
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className="m-0 overflow-hidden rounded-2xl bg-card shadow-[0_1px_2px_rgb(0_0_0/0.06),0_12px_24px_-8px_rgb(0_0_0/0.14),0_40px_80px_-24px_rgb(0_0_0/0.28)] ring-1 ring-foreground/10"
    >
      <div className="flex items-center gap-3 border-b border-border/70 bg-muted/60 px-3.5 py-2.5">
        <span aria-hidden="true" className="flex gap-1.5"><span className="size-2.5 rounded-full bg-[#ff5f56]" /><span className="size-2.5 rounded-full bg-[#ffbd2e]" /><span className="size-2.5 rounded-full bg-[#27c93f]" /></span>
        <span aria-hidden="true" className="mx-auto max-w-[16rem] flex-1 truncate rounded-md border border-border/50 bg-background/80 px-3 py-0.5 text-center font-mono text-[11px] text-muted-foreground">{host}/dashboard{cur.path ? `/${cur.path}` : ""}</span>
        <span aria-hidden="true" className="w-10" />
      </div>
      <div role="tablist" aria-label="Dashboard views" className="flex gap-1 border-b border-border/70 bg-card p-1.5">
        {SHOTS.map((s, n) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={n === i}
            onClick={() => setI(n)}
            className={cn("relative min-h-9 flex-1 overflow-hidden rounded-lg px-2 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", n === i ? "bg-primary/[0.08] text-primary-ink" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
          >
            {s.label}
            {n === i && !paused && !reduced && <span key={`bar-${i}`} aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 origin-left animate-[mk-hero-bar_5s_linear_forwards] bg-brand-action" />}
          </button>
        ))}
      </div>
      <div className="grid">
        {SHOTS.map((s, n) => (
          <div key={s.id} role="tabpanel" aria-hidden={n !== i} className={cn("col-start-1 row-start-1 transition-opacity duration-700 motion-reduce:transition-none", n === i ? "opacity-100" : "pointer-events-none opacity-0")}>
            <Image src={s.src} alt={s.alt} width={1500} height={938} sizes="(min-width: 1024px) 700px, 100vw" priority={n === 0} loading={n === 0 ? undefined : "lazy"} className="block h-auto w-full" />
          </div>
        ))}
      </div>
    </figure>
  );
}
