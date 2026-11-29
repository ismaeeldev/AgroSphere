import { Bell } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { requirePlan } from "@/lib/guards/require-plan";
import { countStockWatchers } from "@/lib/stock-watch/stock-watch";

// Module 12.5 - read-only "Stock watch count" indicator on the product edit page (SRS 3.14.8, Standard+).
// Server component: one bounded grouped query (countStockWatchers, tenant-scoped via RLS + where), fixed
// h-6 row so it never shifts layout. Below Standard (or on any failure) it renders nothing.
export function stockWatchLabel(count: number): string {
  return `${count} ${count === 1 ? "customer" : "customers"} watching`;
}

export async function StockWatchBadge({ tenantId, productId }: { tenantId: string; productId: string }) {
  if (!tenantId) return null;
  let count = 0;
  try {
    if (!(await requirePlan(tenantId, "standard"))) return null;
    count = (await countStockWatchers(tenantId, [productId])).get(productId) ?? 0;
  } catch (err) {
    console.error("[stock-watch] badge count failed", err instanceof Error ? err.message : err);
    return null;
  }
  return (
    <div className="flex h-6 items-center" data-testid="stock-watch-count">
      <Badge variant="secondary">
        <Bell aria-hidden="true" />
        {stockWatchLabel(count)}
      </Badge>
    </div>
  );
}
