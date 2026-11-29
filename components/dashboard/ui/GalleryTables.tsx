"use client";

import { Suspense, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { PackageSearch } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/dashboard/ui/GallerySection";
import { DataTable } from "@/components/dashboard/DataTable";
import { FilterBar, FilterBarActions, FilterField } from "@/components/shared/FilterBar";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Input } from "@/components/ui/input";
import { DateRangePicker } from "@/components/dashboard/ui/DateRangePicker";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";

interface Row { id: string; sku: string; name: string; category: string; stock: number; price: number; status: "active" | "draft" | "out_of_stock" }

// Realistic sample rows (prices in minor units, like every money value in the app).
const ROWS: Row[] = [
  { id: "p1", sku: "NPK-1717-25", name: "NPK 17-17-17 Compound Fertiliser 25 kg", category: "Fertilisers", stock: 142, price: 4_850_00, status: "active" },
  { id: "p2", sku: "UREA-46-50", name: "Urea 46% Nitrogen 50 kg", category: "Fertilisers", stock: 8, price: 7_200_00, status: "active" },
  { id: "p3", sku: "GLY-480-5L", name: "Glyphosate 480 SL Herbicide 5 L", category: "Crop protection", stock: 0, price: 3_150_00, status: "out_of_stock" },
  { id: "p4", sku: "MZ-HYB-10", name: "Hybrid Maize Seed (certified) 10 kg", category: "Seeds", stock: 64, price: 2_900_00, status: "active" },
  { id: "p5", sku: "DRIP-16-200", name: "Drip irrigation tape 16 mm, 200 m roll", category: "Irrigation", stock: 23, price: 5_400_00, status: "draft" },
  { id: "p6", sku: "BIO-NEEM-1L", name: "Neem oil biopesticide concentrate 1 L", category: "Crop protection", stock: 311, price: 980_00, status: "active" },
  { id: "p7", sku: "LIME-AG-40", name: "Agricultural lime 40 kg bag", category: "Soil health", stock: 5, price: 640_00, status: "active" },
];
const money = (n: number) => `PKR ${(n / 100).toLocaleString("en-PK", { minimumFractionDigits: 0 })}`;

const COLUMNS: ColumnDef<Row, unknown>[] = [
  { accessorKey: "name", header: "Product", meta: { mobile: "title" }, cell: ({ row }) => (<div className="min-w-0"><p className="truncate font-medium">{row.original.name}</p><p className="font-mono text-xs text-muted-foreground">{row.original.sku}</p></div>) },
  { accessorKey: "category", header: "Category", meta: { mobile: "field" } },
  { accessorKey: "stock", header: "Stock", meta: { numeric: true, mobile: "field" }, cell: ({ row }) => <span className="tabular-nums">{row.original.stock}</span> },
  { accessorKey: "price", header: "Price", meta: { numeric: true, mobile: "field" }, cell: ({ row }) => <span className="tabular-nums">{money(row.original.price)}</span> },
  { accessorKey: "status", header: "Status", meta: { mobile: "badge" }, cell: ({ row }) => <StatusBadge status={row.original.status === "active" ? "active" : row.original.status === "draft" ? "draft" : "out_of_stock"} /> },
];

const PRESETS: ViewPreset[] = [{ name: "Low stock", query: "view=low-stock" }, { name: "Drafts", query: "status=draft" }];
const EMPTY = { icon: PackageSearch, title: "No products yet", description: "Add your first product to start selling.", action: { label: "Add product", href: "/dashboard/products/new" } };

/** DataTable (toolbar, selection + bulk bar, Export CSV, mobile cards, loading/empty/filtered/error), FilterBar, DateRangePicker and SavedViews. */
export function GalleryTables() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const filtered = useMemo(() => ROWS.filter((r) => (!status || r.status === status) && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [status, q]);
  const common = { columns: COLUMNS, getRowId: (r: Row) => r.id, emptyState: EMPTY } as const;
  return (
    <>
      <Section title="FilterBar, saved views, date range">
        <Suspense fallback={null}>
          <FilterBar aria-label="Product filters">
            <FilterField label="Search" htmlFor="gt-q" grow>
              <Input id="gt-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or SKU" />
            </FilterField>
            <FilterField label="Status" htmlFor="gt-status" half>
              <NativeSelect id="gt-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="out_of_stock">Out of stock</option>
              </NativeSelect>
            </FilterField>
            <DateRangePicker timeZone="Asia/Karachi" optional shallow withComparison={false} captions="filterbar" />
            <FilterBarActions>
              <Button variant="ghost" onClick={() => { setQ(""); setStatus(""); }} disabled={!q && !status}>Clear filters</Button>
              <SavedViews storageKey="gallery-products" presets={PRESETS} apply={(query) => toast(`Apply view: ${query}`)} />
            </FilterBarActions>
          </FilterBar>
        </Suspense>
      </Section>
      <Section title="DataTable: data (toolbar, selection, bulk bar, row actions, Export)">
        <DataTable<Row>
          {...common}
          data={filtered}
          aria-label="Products sample"
          enableRowSelection
          toolbar
          pageSize={5}
          isFiltered={!!q || !!status}
          onClearFilters={() => { setQ(""); setStatus(""); }}
          rowLabel={(r) => r.name}
          rowActions={(r) => [{ label: "Edit", href: "/dashboard/products" }, { label: "Duplicate", onSelect: () => toast(`Duplicated ${r.sku}`) }, { label: "Delete", destructive: true, separatorBefore: true, onSelect: () => toast.error(`Delete ${r.sku}?`) }]}
          bulkActions={(rows) => <Button size="sm" variant="outline" onClick={() => toast(`${rows.length} archived`)}>Archive {rows.length}</Button>}
          exportAll={{ onExport: () => { toast("Export started"); }, label: "Export CSV" }}
        />
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="DataTable: loading"><DataTable<Row> {...common} data={[]} isLoading aria-label="Loading sample" /></Section>
        <Section title="DataTable: empty"><DataTable<Row> {...common} data={[]} aria-label="Empty sample" /></Section>
        <Section title="DataTable: filtered, no results"><DataTable<Row> {...common} data={[]} isFiltered onClearFilters={() => toast("Filters cleared")} aria-label="Filtered empty sample" /></Section>
        <Section title="DataTable: error"><DataTable<Row> {...common} data={[]} error={{ message: "We could not load products.", onRetry: () => { toast("Retrying"); } }} aria-label="Error sample" /></Section>
      </div>
    </>
  );
}
