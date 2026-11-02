"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { savingsPercent } from "@/lib/pricing/volume-pricing";

// Module 12.4 (SRS 3.14.10) - "Buy more, save more". Collapsed by default. Prices arrive pre-resolved
// from the server (plan-gated there); this component only formats. Savings floor to a whole percent.
export interface VolumeTierRow {
  minQty: number;
  price: number;
  priceLabel: string;
}

export function VolumePricingTable({ basePrice, basePriceLabel, tiers }: { basePrice: number; basePriceLabel: string; tiers: VolumeTierRow[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  if (tiers.length === 0) return null;
  const rows = [{ minQty: 1, price: basePrice, priceLabel: basePriceLabel }, ...tiers];
  return (
    <div className="w-full basis-full rounded-lg border border-border bg-card text-card-foreground">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        Buy more, save more
        {open ? <ChevronUp className="h-5 w-5" aria-hidden="true" /> : <ChevronDown className="h-5 w-5" aria-hidden="true" />}
      </button>
      {open && (
        <div id={panelId} className="overflow-x-auto px-4 pb-4">
          <table className="w-full text-left text-base">
            <caption className="sr-only">Price per unit by quantity</caption>
            <thead>
              <tr className="text-muted-foreground">
                <th scope="col" className="py-2 pr-4 font-medium">Quantity</th>
                <th scope="col" className="py-2 pr-4 font-medium">Price per unit</th>
                <th scope="col" className="py-2 font-medium"><span className="sr-only">Savings</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const save = i === 0 ? 0 : savingsPercent(basePrice, r.price);
                const next = rows[i + 1];
                return (
                  <tr key={r.minQty} className="border-t border-border">
                    <td className="py-2 pr-4">{next ? `${r.minQty}\u2013${next.minQty - 1}` : `${r.minQty}+`}</td>
                    <td className="py-2 pr-4 font-semibold">{r.priceLabel}</td>
                    <td className="py-2">
                      {save > 0 && <span className="rounded-full bg-secondary px-2 py-0.5 text-sm font-semibold text-secondary-foreground">Save {save}%</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
