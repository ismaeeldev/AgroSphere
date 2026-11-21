"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ArrowRight, Leaf } from "lucide-react";
import { cn } from "@/lib/utils";
import { PackArt } from "./DemoPanels";
import { PRODUCTS, cents, usd } from "./demo-data";

// "Try it": type your business name and see the storefront and the real subdomain format it would get. The host format comes from
// the server (rootDomain/schemeFor in lib/tenant-host); this component only slugifies. Availability is NOT checked here, so the
// copy says the final address is confirmed during the application.
const THEMES = [
  { id: "forest", label: "Forest", bg: "var(--primary)", fg: "var(--primary-foreground)" },
  { id: "harvest", label: "Harvest", bg: "var(--accent)", fg: "var(--accent-foreground)" },
  { id: "meadow", label: "Meadow", bg: "var(--secondary)", fg: "var(--secondary-foreground)" },
] as const;

export function slugify(raw: string) {
  return raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function StorePreview({ root, scheme }: { root: string; scheme: "http" | "https" }) {
  const [name, setName] = useState("Highland Agro Supplies");
  const [theme, setTheme] = useState<(typeof THEMES)[number]["id"]>("forest");
  const inputId = useId();
  const slug = slugify(name) || "your-store";
  const shown = name.trim() || "Your Store";
  const initials = shown.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const th = THEMES.find((x) => x.id === theme) ?? THEMES[0];

  return (
    <div className="@container rounded-3xl border border-border/80 bg-card p-4 shadow-[0_30px_70px_-40px_rgba(10,50,22,0.45)] sm:p-6">
      <div className="grid gap-3">
        <label htmlFor={inputId} className="text-sm font-semibold text-foreground">Your business name</label>
        <input
          id={inputId}
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 48))}
          maxLength={48}
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. Highland Agro Supplies"
          className="h-12 w-full rounded-xl border border-input bg-background px-4 text-base text-foreground outline-none transition-shadow placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">Storefront colour</legend>
          <span className="mr-1 text-xs font-medium text-muted-foreground" aria-hidden="true">Colour</span>
          {THEMES.map((x) => (
            <label key={x.id} className="relative cursor-pointer">
              <input type="radio" name="lp-theme" value={x.id} checked={theme === x.id} onChange={() => setTheme(x.id)} className="peer sr-only" />
              <span className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-background px-3 text-xs font-semibold text-foreground peer-checked:border-primary peer-checked:bg-primary/[0.06] peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                <span className="size-4 rounded-full ring-1 ring-black/10" style={{ background: x.bg }} aria-hidden="true" />
                {x.label}
              </span>
            </label>
          ))}
        </fieldset>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-border/80 bg-background" aria-label={`Sample storefront preview for ${shown}`} role="group">
        <div className="flex items-center gap-2 border-b border-border/70 bg-muted/50 px-3 py-2" aria-hidden="true">
          <span className="size-2 rounded-full bg-[#ff5f57]/80" /><span className="size-2 rounded-full bg-[#febc2e]/80" /><span className="size-2 rounded-full bg-[#28c840]/80" />
          <span className="ml-1 min-w-0 flex-1 truncate rounded-md bg-background px-2.5 py-1 font-mono text-[11px] text-foreground ring-1 ring-border/60">{scheme}://<strong className="font-semibold">{slug}</strong>.{root}</span>
        </div>
        <div className="flex items-center gap-2.5 px-3 py-3" style={{ background: th.bg, color: th.fg }}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/20 font-display text-sm font-semibold">{initials || <Leaf className="size-4" />}</span>
          <p className="min-w-0 truncate font-display text-lg font-semibold">{shown}</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 p-3 @md:grid-cols-3">
          {[PRODUCTS[0], PRODUCTS[3], PRODUCTS[4]].map((p, i) => (
            <div key={p.id} className={cn("rounded-xl border border-border/70 bg-card p-2", i === 2 && "hidden @md:block")}>
              <PackArt kind={i === 2 ? "bottle" : "bag"} tone={i === 0 ? "green" : i === 1 ? "sky" : "amber"} className="h-12 w-full" />
              <p className="mt-1.5 truncate text-xs font-semibold text-foreground">{p.name}</p>
              <p className="text-[11px] tabular-nums text-muted-foreground">{p.pack} · {usd(cents(p.price))}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-col items-start justify-between gap-3 @md:flex-row @md:items-center">
        <p className="text-xs leading-relaxed text-muted-foreground">Sample products. Your address is confirmed during your application.</p>
        <Link href="/get-started" className="group inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg text-sm font-semibold text-primary-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          Apply for this store
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
