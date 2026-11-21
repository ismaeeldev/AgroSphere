"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { PRODUCTS, cents, usd } from "./demo-data";

// Interactive "try it": instant, honest value. Rates below are SAMPLE base rates; in the product every retailer sets their own base
// rates and infestation multipliers. Same arithmetic shape as the storefront dose calculator: area x rate x multiplier, rounded up to whole packs.
const SPEC: Record<string, { rate: number; unit: "kg" | "L"; pack: number }> = {
  mz: { rate: 2.0, unit: "kg", pack: 1 },
  lc: { rate: 0.3, unit: "L", pack: 1 },
  gl: { rate: 3.0, unit: "L", pack: 5 },
  cu: { rate: 2.5, unit: "kg", pack: 1 },
  ab: { rate: 0.5, unit: "L", pack: 0.25 },
};
const LEVELS = [
  { id: "low", label: "Low", mult: 0.8 },
  { id: "med", label: "Medium", mult: 1 },
  { id: "high", label: "High", mult: 1.25 },
] as const;

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function DoseCalculator() {
  const [pid, setPid] = useState("mz");
  const [area, setArea] = useState("3.5");
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("med");
  const uid = useId();
  const p = PRODUCTS.find((x) => x.id === pid) ?? PRODUCTS[0];
  const s = SPEC[p.id];
  const ha = Math.min(500, Math.max(0, Number(area) || 0));
  const mult = LEVELS.find((l) => l.id === level)?.mult ?? 1;
  const total = ha * s.rate * mult;
  const packs = Math.max(0, Math.ceil(total / s.pack - 1e-9)) || 0; // `|| 0` normalises -0
  const cost = cents(p.price) * packs;

  const field = "h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="grid gap-3 @container">
      <div className="grid gap-3 @md:grid-cols-2">
        <div className="grid gap-1.5">
          <label htmlFor={`${uid}-p`} className="text-xs font-semibold text-foreground">Product</label>
          <select id={`${uid}-p`} value={pid} onChange={(e) => setPid(e.target.value)} className={field}>
            {PRODUCTS.map((x) => (<option key={x.id} value={x.id}>{x.name}</option>))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${uid}-a`} className="text-xs font-semibold text-foreground">Field area (ha)</label>
          <input id={`${uid}-a`} type="number" inputMode="decimal" min={0} max={500} step={0.1} value={area} onChange={(e) => setArea(e.target.value)} className={cn(field, "tabular-nums")} />
        </div>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="text-xs font-semibold text-foreground">Infestation level</legend>
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted p-1">
          {LEVELS.map((l) => (
            <label key={l.id} className="relative cursor-pointer">
              <input type="radio" name={`${uid}-lvl`} checked={level === l.id} onChange={() => setLevel(l.id)} className="peer sr-only" />
              <span className="flex min-h-11 items-center justify-center rounded-lg text-xs font-semibold text-muted-foreground peer-checked:bg-card peer-checked:text-primary-ink peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring">{l.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div aria-live="polite" className="grid grid-cols-3 gap-2 rounded-xl bg-primary px-3 py-3 text-primary-foreground">
        <div className="min-w-0"><p className="text-[11px] text-primary-foreground/75">Dose</p><p className="truncate text-lg font-semibold tabular-nums">{fmt(total)} {s.unit}</p></div>
        <div className="min-w-0"><p className="text-[11px] text-primary-foreground/75">Packs ({p.pack})</p><p className="truncate text-lg font-semibold tabular-nums">{packs}</p></div>
        <div className="min-w-0"><p className="text-[11px] text-primary-foreground/75">Cost</p><p className="truncate text-lg font-semibold tabular-nums">{usd(cost)}</p></div>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">Sample base rate {p.rate}. In your store you set the base rates and multipliers; always follow the label.</p>
    </div>
  );
}
