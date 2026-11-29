"use client";

import { savingsPercent, tiersReachableWithStock } from "@/lib/pricing/volume-pricing";
import { Collapsible } from "./Collapsible";

// Module 12.4 (SRS 3.14.10) - "Buy more, save more". Collapsed by default, and it opens with the same smooth height animation as the product
// information accordions (see Collapsible). Prices arrive pre-resolved from the server (plan-gated there); this component only formats.
// Savings floor to a whole percent.
export interface VolumeTierRow {
  minQty: number;
  price: number;
  priceLabel: string;
}

// F-2148: a tier that needs more units than the product has in stock can never be reached, so it is not shown.
export function VolumePricingTable({ basePrice, basePriceLabel, tiers: allTiers, stock }: { basePrice: number; basePriceLabel: string; tiers: VolumeTierRow[]; stock?: number }) {
  const tiers = stock === undefined ? allTiers : tiersReachableWithStock(allTiers, stock);
  if (tiers.length === 0) return null;
  const rows = [{ minQty: 1, price: basePrice, priceLabel: basePriceLabel }, ...tiers];
  return (
    <Collapsible title="Buy more, save more" variant="card" className="basis-full">
      <div className="overflow-x-auto">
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
                  <td className="py-2 pr-4">{next ? `${r.minQty}–${next.minQty - 1}` : `${r.minQty}+`}</td>
                  <td className="py-2 pr-4 font-semibold text-foreground">{r.priceLabel}</td>
                  <td className="py-2">
                    {save > 0 && <span className="rounded-full bg-secondary px-2 py-0.5 text-sm font-semibold text-secondary-foreground">Save {save}%</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Collapsible>
  );
}
