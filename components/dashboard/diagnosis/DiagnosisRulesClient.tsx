"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "@/lib/toast";
import { Info, Loader2, RotateCcw, SlidersHorizontal } from "lucide-react";
import { DataTable } from "@/components/dashboard/DataTable";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

// Module 11.3 (SRS 3.12.2) - Disease to Product Mapping Rules. One row per Kindwise disease category with its
// default role tag. The mapping control picks a SPECIFIC product or a category override, or "Automatic".
const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const AUTO = "auto";

interface RuleRow {
  diseaseCategory: string;
  diseaseLabel: string;
  roleTag: string;
  override: { type: "product" | "category"; id: string; name: string; unavailable: boolean } | null;
}
interface Option { id: string; name: string }

const valueOf = (r: RuleRow) => (r.override ? `${r.override.type === "product" ? "p" : "c"}:${r.override.id}` : AUTO);

export function DiagnosisRulesClient() {
  const [rows, setRows] = useState<RuleRow[]>([]);
  const [products, setProducts] = useState<Option[]>([]);
  const [categories, setCategories] = useState<Option[]>([]);
  const [thresholdPercent, setThresholdPercent] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/ai/diagnosis-rules");
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setRows(body.rows ?? []);
      setProducts(body.products ?? []);
      setCategories(body.categories ?? []);
      setThresholdPercent(body.thresholdPercent ?? null);
      setLoadError(false);
    } catch (err) {
      setLoadError(true);
      toast.error(apiErrorMessage(err, "Could not load the mapping rules. Check your connection and try again."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const save = useCallback(
    async (row: RuleRow, value: string) => {
      if (busy) return;
      setBusy(row.diseaseCategory);
      try {
        const res =
          value === AUTO
            ? await fetch(`/api/dashboard/ai/diagnosis-rules?diseaseCategory=${encodeURIComponent(row.diseaseCategory)}`, { method: "DELETE" })
            : await fetch("/api/dashboard/ai/diagnosis-rules", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  diseaseCategory: row.diseaseCategory,
                  ...(value.startsWith("p:") ? { overrideProductId: value.slice(2) } : { overrideCategoryId: value.slice(2) }),
                }),
              });
        if (!res.ok) throw parseApiError(await res.json().catch(() => null));
        toast.success(value === AUTO ? `${row.diseaseLabel} reset to automatic.` : `${row.diseaseLabel} mapping saved.`);
        await load();
      } catch (err) {
        toast.error(apiErrorMessage(err, "Could not save this mapping. Try again."));
      } finally {
        setBusy(null);
      }
    },
    [busy, load],
  );

  const columns = useMemo<ColumnDef<RuleRow, unknown>[]>(
    () => [
      { accessorKey: "diseaseLabel", header: "Disease category", cell: ({ row }) => <span className="font-medium tracking-tight text-foreground">{row.original.diseaseLabel}</span> },
      { accessorKey: "roleTag", header: "Role tag", cell: ({ row }) => <Badge variant="outline" className="capitalize text-xs font-medium border-border/80 bg-muted/40 shadow-2xs text-muted-foreground">{row.original.roleTag}</Badge> },
      {
        id: "mapping",
        header: "Mapping",
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original;
          const items = [
            { value: AUTO, label: "Automatic (by role tag)" },
            ...products.map((p) => ({ value: `p:${p.id}`, label: p.name })),
            ...categories.map((c) => ({ value: `c:${c.id}`, label: `Category: ${c.name}` })),
          ];
          const current = valueOf(r);
          // An override that points at a product that was archived/deactivated is still shown (and flagged).
          const orphan = !!r.override && !items.some((i) => i.value === current);
          if (orphan && r.override) items.push({ value: current, label: r.override.name });
          return (
            <div className="flex min-w-0 flex-col gap-1">
              <Select value={current} onValueChange={(v) => void save(r, v as string)} items={items} disabled={busy === r.diseaseCategory}>
                <SelectTrigger aria-label={`Mapping for ${r.diseaseLabel}`} className={cn("min-h-11 w-full md:min-h-8 md:min-w-48 md:w-72 rounded-lg border-input/80 bg-background/80 shadow-2xs transition-colors duration-150 hover:border-foreground/30 motion-reduce:transition-none", FOCUS_RING)}>
                  <SelectValue placeholder="Automatic (by role tag)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>Automatic (by role tag)</SelectItem>
                  {products.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Products</SelectLabel>
                      {products.map((p) => <SelectItem key={p.id} value={`p:${p.id}`}>{p.name}</SelectItem>)}
                    </SelectGroup>
                  )}
                  {categories.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>Categories</SelectLabel>
                      {categories.map((c) => <SelectItem key={c.id} value={`c:${c.id}`}>Category: {c.name}</SelectItem>)}
                    </SelectGroup>
                  )}
                  {orphan && r.override && <SelectItem value={current}>{r.override.name}</SelectItem>}
                </SelectContent>
              </Select>
              {r.override?.unavailable && (
                <span className="text-xs text-muted-foreground">This product is archived or inactive, so no product is recommended for this disease.</span>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.override ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy === row.original.diseaseCategory} onClick={() => void save(row.original, AUTO)} className={cn("min-h-11 rounded-lg border border-transparent hover:border-border/60 hover:bg-muted/60 transition-colors duration-150 motion-reduce:transition-none md:min-h-8", FOCUS_RING)}>
              {busy === row.original.diseaseCategory ? <Loader2 className="mr-1.5 size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCcw className="mr-1.5 size-3.5 text-muted-foreground" aria-hidden="true" />}
              Reset to automatic
            </Button>
          ) : null,
      },
    ],
    [products, categories, busy, save],
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Disease to product rules"
        description="Choose which product is recommended for each disease category."
        backHref="/dashboard/ai/diagnosis"
        backLabel="Image diagnosis"
        className="pb-0"
      />
      <div role="note" className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3.5 text-sm shadow-2xs backdrop-blur-xs">
        <div className="flex size-6 shrink-0 items-center justify-center rounded-md border border-warning/30 bg-warning/10 text-warning-ink shadow-2xs">
          <Info className="size-3.5" aria-hidden="true" />
        </div>
        <p className="leading-relaxed text-foreground">
          Recommendations below the confidence threshold never show a product, regardless of these mapping rules.
          {thresholdPercent != null && <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground"> (Platform threshold: {thresholdPercent}%.)</span>}
        </p>
      </div>
      {loadError && rows.length === 0 ? (
        <ListErrorPanel noun="mapping rules" onRetry={() => { setLoading(true); return load(); }} />
      ) : (
      <DataTable
        columns={columns}
        data={rows}
        isLoading={loading}
        pageSize={50}
        getRowId={(r) => r.diseaseCategory}
        emptyState={{ icon: SlidersHorizontal, title: "No disease categories", description: "Categories load from the diagnosis vendor's fixed list." }}
      />
      )}
    </div>
  );
}
