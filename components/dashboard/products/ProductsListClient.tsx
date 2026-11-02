"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import {
  Package,
  PackageX,
  TriangleAlert,
  MoreVertical,
  Loader2,
} from "lucide-react";
import { isLowStock, resolveLowStockThreshold } from "@/lib/low-stock";
import { DataTable } from "@/components/shared/DataTable";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { parseApiError } from "@/lib/api-error";

// `items` on each filter Select: without it Base UI's closed trigger renders the raw VALUE
// ("all", "in_stock", a category cuid) instead of the option's label.
const STOCK_ITEMS = [
  { value: "all", label: "All stock" },
  { value: "in_stock", label: "In stock" },
  { value: "low_stock", label: "Low stock" },
  { value: "out_of_stock", label: "Out of stock" },
];
const STATUS_ITEMS = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "archived", label: "Archived" },
];
const REGULATORY_ITEMS = [
  { value: "all", label: "All classes" },
  { value: "general_use", label: "General use" },
  { value: "restricted_use", label: "Restricted use" },
];

interface ProductRow {
  id: string;
  name: string;
  categoryId: string;
  price: number;
  currency: string;
  images: string[];
  stock: number;
  lowStockThreshold: number | null;
  regulatoryClass: "general_use" | "restricted_use";
  isActive: boolean;
  archivedAt: string | null;
  hasDosageConfig?: boolean;
}

interface CategoryOption {
  id: string;
  name: string;
}

type StockStatus = "all" | "in_stock" | "low_stock" | "out_of_stock";
type ActiveStatus = "all" | "active" | "inactive" | "archived";

function statusOf(p: ProductRow): "active" | "inactive" | "archived" {
  if (p.archivedAt) return "archived";
  return p.isActive ? "active" : "inactive";
}

function statusBadgeClass(status: "active" | "inactive" | "archived") {
  if (status === "active") return "bg-success/20 text-success";
  if (status === "inactive") return "bg-muted text-muted-foreground";
  return "bg-destructive/10 text-destructive/70";
}

// initialCategoryId: seeded from `/dashboard/products?category={id}` — the link 6.3's
// delete-blocked dialog sends the tenant to. Without it the page silently ignored the query param
// and showed every product, defeating the "go reassign/archive these" resolution path.
export function ProductsListClient({ initialCategoryId, initialStockFilter }: { initialCategoryId?: string; initialStockFilter?: "low_stock" } = {}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [defaultLowStockThreshold, setDefaultLowStockThreshold] = useState(5);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>(initialCategoryId || "all");
  const [stockFilter, setStockFilter] = useState<StockStatus>(initialStockFilter ?? "all");
  const [activeFilter, setActiveFilter] = useState<ActiveStatus>("all");
  const [regulatoryFilter, setRegulatoryFilter] = useState<"all" | "general_use" | "restricted_use">("all");

  const [selectedRows, setSelectedRows] = useState<ProductRow[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [restockOpenId, setRestockOpenId] = useState<string | null>(null);
  const [restockValue, setRestockValue] = useState("");
  const [restockSaving, setRestockSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  // Bumped to remount the DataTable (clearing its internal checkbox state) whenever the parent's
  // selection must be reset — after a bulk action, a hard delete, or a filter change. Without
  // it the table kept rows visibly checked while `selectedRows` was empty (or, on a filter
  // change, kept acting on rows that were no longer visible).
  const [selectionEpoch, setSelectionEpoch] = useState(0);

  function clearSelection() {
    if (selectedRows.length === 0) return;
    setSelectedRows([]);
    setSelectionEpoch((e) => e + 1);
  }
  const [deleteTarget, setDeleteTarget] = useState<ProductRow | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/products");
      const body = await res.json().catch(() => null);
      // A failed fetch must NOT fall through to `products = []` — that would render the
      // brand-new-tenant "No products yet" empty state for a tenant that has a full catalog.
      if (!res.ok || !body) throw new Error("load_failed");
      setProducts(body.products ?? []);
      setCategories(body.categories ?? []);
      setDefaultLowStockThreshold(body.defaultLowStockThreshold ?? 5);
      setLoadError(false);
    } catch {
      setLoadError(true);
      toast.error("Could not load products.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
  }, []);

  const categoryNameById = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const categoryItems = useMemo(() => {
    const items = [{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))];
    // A ?category= id that isn't one of this tenant's categories (stale link, deleted category)
    // still filters to zero rows, but must not render as a raw cuid in the trigger.
    if (categoryFilter !== "all" && !categoryNameById.has(categoryFilter)) {
      items.push({ value: categoryFilter, label: loading ? "Loading…" : "Unknown category" });
    }
    return items;
  }, [categories, categoryFilter, categoryNameById, loading]);

  const filtered = useMemo(() => {
    return products.filter((p) => {
      const status = statusOf(p);
      if (activeFilter !== "all" && status !== activeFilter) return false;
      if (categoryFilter !== "all" && p.categoryId !== categoryFilter) return false;
      if (regulatoryFilter !== "all" && p.regulatoryClass !== regulatoryFilter) return false;
      if (stockFilter !== "all") {
        const isOut = p.stock === 0;
        const isLow = p.stock > 0 && isLowStock(p.stock, p.lowStockThreshold, defaultLowStockThreshold);
        if (stockFilter === "out_of_stock" && !isOut) return false;
        if (stockFilter === "low_stock" && !isLow) return false;
        if (stockFilter === "in_stock" && (isOut || isLow)) return false;
      }
      if (search.trim() && !p.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
      return true;
    });
  }, [products, activeFilter, categoryFilter, regulatoryFilter, stockFilter, search, defaultLowStockThreshold]);

  async function handleBulkAction(action: "activate" | "deactivate" | "archive") {
    if (selectedRows.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/dashboard/products/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedRows.map((r) => r.id), action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(`${body.updatedCount} product${body.updatedCount === 1 ? "" : "s"} updated.`);
      if (body.skippedRestricted > 0) {
        toast.warning(
          `${body.skippedRestricted} restricted-use product${body.skippedRestricted === 1 ? " was" : "s were"} not activated — upload an approved label document first.`
        );
      }
      clearSelection();
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk action failed.");
    } finally {
      setBulkBusy(false);
    }
  }

  // Row-level "Archive" ALWAYS archives (reversible-in-data, never destroys anything) via the bulk
  // route with a single id. Permanent deletion is a SEPARATE, confirmed "Delete" action below —
  // previously "Archive" called the DELETE route directly, which silently and irreversibly
  // hard-deleted any product without order history, with no confirmation.
  async function handleRowAction(product: ProductRow, action: "deactivate" | "activate" | "archive") {
    try {
      const res = await fetch("/api/dashboard/products/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [product.id], action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (action === "activate" && body.skippedRestricted > 0) {
        toast.error("Upload an approved label document before activating a restricted-use product.");
        return;
      }
      toast.success(
        action === "activate" ? "Product activated." : action === "deactivate" ? "Product deactivated." : "Product archived."
      );
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    }
  }

  // DELETE route: hard-deletes only when there is zero order history, otherwise archives instead
  // (never overridable). Two DISTINCT toasts so the tenant knows which actually happened.
  async function handleDelete(product: ProductRow) {
    setDeleteTarget(null);
    try {
      const res = await fetch(`/api/dashboard/products/${product.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (body.archived) {
        toast.warning(body.message);
      } else {
        toast.success(body.message);
        clearSelection();
      }
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed.");
    }
  }

  function openRestock(product: ProductRow) {
    setRestockValue(String(product.stock));
    setRestockOpenId(product.id);
  }

  async function saveRestock(productId: string) {
    const parsedValue = Number(restockValue);
    if (!Number.isInteger(parsedValue) || parsedValue < 0) {
      toast.error("Stock must be a whole number of 0 or greater.");
      return;
    }
    setRestockSaving(true);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/restock`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stock: parsedValue }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Stock updated.");
      setRestockOpenId(null);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update stock.");
    } finally {
      setRestockSaving(false);
    }
  }

  const columns = useMemo<ColumnDef<ProductRow, unknown>[]>(
    () => [
      {
        id: "thumbnail",
        header: "",
        enableSorting: false,
        cell: ({ row }) => {
          const img = row.original.images[0];
          return img ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin
            <img src={img} alt={row.original.name} className="h-10 w-10 rounded object-cover" />
          ) : (
            <div className="h-10 w-10 rounded bg-muted" />
          );
        },
      },
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
      },
      {
        id: "category",
        header: "Category",
        cell: ({ row }) => categoryNameById.get(row.original.categoryId) ?? "—",
      },
      {
        accessorKey: "price",
        header: "Price",
        meta: { numeric: true },
        cell: ({ row }) => `${row.original.currency} ${row.original.price.toFixed(2)}`,
      },
      {
        accessorKey: "stock",
        header: "Stock",
        meta: { numeric: true },
        cell: ({ row }) => {
          const p = row.original;
          // Same shared rule the Storefront's "Only {N} left" cue reads (lib/low-stock.ts, Module 7.3).
          const threshold = resolveLowStockThreshold(p.lowStockThreshold, defaultLowStockThreshold);
          const isLow = isLowStock(p.stock, p.lowStockThreshold, defaultLowStockThreshold);
          // Module 9.3: the "No dosage config" nudge is STACKED below (never beside) the low-stock
          // indicator so the two never compete for horizontal space. Live products only.
          const needsDosage = p.hasDosageConfig === false && p.isActive && !p.archivedAt;
          return (
            <span className="flex flex-col items-end gap-1">
            <span className="inline-flex items-center gap-1">
              {p.stock}
              {isLow && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger
                      render={<span className="inline-flex" />}
                    >
                      <TriangleAlert className="text-warning h-4 w-4" />
                    </TooltipTrigger>
                    <TooltipContent>Below threshold ({threshold})</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </span>
              {needsDosage && (
                <Badge
                  render={<Link href={`/dashboard/dosage-calculator/products?highlight=${p.id}`} />}
                  className="bg-warning/20 text-warning focus-visible:ring-2 focus-visible:ring-ring"
                >
                  No dosage config
                </Badge>
              )}
            </span>
          );
        },
      },
      {
        id: "regulatoryClass",
        header: "Regulatory",
        cell: ({ row }) => {
          const isRestricted = row.original.regulatoryClass === "restricted_use";
          return (
            <Badge className={isRestricted ? "bg-warning/20 text-warning" : "bg-muted text-muted-foreground"}>
              {isRestricted ? "Restricted use" : "General use"}
            </Badge>
          );
        },
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = statusOf(row.original);
          return <Badge className={statusBadgeClass(status)}>{status}</Badge>;
        },
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          const status = statusOf(p);
          return (
            <div className="flex items-center justify-end gap-1">
              <Popover open={restockOpenId === p.id} onOpenChange={(open) => !open && setRestockOpenId(null)}>
                <PopoverTrigger
                  render={<span className="sr-only" />}
                />
                <PopoverContent>
                  <div className="flex flex-col gap-2">
                    <label htmlFor={`restock-${p.id}`} className="text-sm font-medium">
                      Update stock
                    </label>
                    <Input
                      id={`restock-${p.id}`}
                      type="number"
                      min={0}
                      step={1}
                      value={restockValue}
                      onChange={(e) => setRestockValue(e.target.value)}
                      className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setRestockOpenId(null)} disabled={restockSaving}>
                        Cancel
                      </Button>
                      <Button size="sm" onClick={() => void saveRestock(p.id)} disabled={restockSaving}>
                        {restockSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
                      </Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                  }
                >
                  <MoreVertical className="h-4 w-4" />
                  <span className="sr-only">Product actions</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => router.push(`/dashboard/products/${p.id}/edit`)}>
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => openRestock(p)}>Restock</DropdownMenuItem>
                  {status !== "archived" && (
                    <DropdownMenuItem onClick={() => void handleRowAction(p, p.isActive ? "deactivate" : "activate")}>
                      {p.isActive ? "Deactivate" : "Activate"}
                    </DropdownMenuItem>
                  )}
                  {status !== "archived" && (
                    <DropdownMenuItem onClick={() => void handleRowAction(p, "archive")}>Archive</DropdownMenuItem>
                  )}
                  <DropdownMenuItem variant="destructive" onClick={() => setDeleteTarget(p)}>
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    // restockValue/restockSaving/restockOpenId are read inside cell renderers via closures, so the
    // columns array must be rebuilt when they change for the Popover's controlled state to work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [categoryNameById, defaultLowStockThreshold, restockOpenId, restockValue, restockSaving, router]
  );

  // Module 12.1: the export route takes the same filters as this list.
  const exportParams = new URLSearchParams();
  if (search.trim()) exportParams.set("search", search.trim());
  if (categoryFilter !== "all") exportParams.set("category", categoryFilter);
  if (stockFilter !== "all") exportParams.set("stock", stockFilter);
  if (activeFilter !== "all") exportParams.set("status", activeFilter);
  if (regulatoryFilter !== "all") exportParams.set("regulatory", regulatoryFilter);
  const exportHref = `/api/dashboard/products/export${exportParams.size ? `?${exportParams}` : ""}`;
  const exportFiltered = exportParams.size > 0;

  const totalCount = products.length;
  const activeCount = products.filter((p) => statusOf(p) === "active").length;

  if (!loading && loadError && totalCount === 0) {
    return (
      <EmptyState
        icon={PackageX}
        title="Could not load products"
        description="Something went wrong while loading your catalog. Check your connection and try again."
        action={{ label: "Retry", onClick: () => void load() }}
      />
    );
  }

  // Brand-new tenant: zero products at all — 6.2's "add first product" prompt.
  if (!loading && totalCount === 0) {
    return (
      <EmptyState
        icon={Package}
        title="No products yet"
        description="Add your first product to start building your storefront catalog."
        action={{ label: "Add Product", onClick: () => router.push("/dashboard/products/new") }}
        secondaryAction={{ label: "Import from CSV", onClick: () => router.push("/dashboard/products/import") }}
      />
    );
  }

  // All-archived: products exist, none active (and none merely inactive-but-not-archived —
  // per the spec's trigger condition COUNT(archivedAt IS NULL) === 0).
  const liveCount = products.filter((p) => !p.archivedAt).length;
  if (!loading && totalCount > 0 && liveCount === 0) {
    return (
      <EmptyState
        icon={PackageX}
        title="All products archived"
        description="All products archived — your catalog is currently empty on the storefront."
        action={{ label: "Add Product", onClick: () => router.push("/dashboard/products/new") }}
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Products</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button render={<Link href="/dashboard/products/import" />} nativeButton={false} variant="outline" className="min-h-11">
            Import CSV
          </Button>
          <Button render={<a href={exportHref} download />} nativeButton={false} variant="outline" className="min-h-11">
            Export CSV
          </Button>
          <Button render={<Link href="/dashboard/products/new" />} nativeButton={false}>
            Add Product
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          placeholder="Search by name…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); clearSelection(); }}
          aria-label="Search products by name"
          className="w-56 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
        <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v as string); clearSelection(); }} items={categoryItems}>
          <SelectTrigger aria-label="Category filter"><SelectValue placeholder="Category" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={stockFilter} onValueChange={(v) => { setStockFilter(v as StockStatus); clearSelection(); }} items={STOCK_ITEMS}>
          <SelectTrigger aria-label="Stock status filter"><SelectValue placeholder="Stock status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All stock</SelectItem>
            <SelectItem value="in_stock">In stock</SelectItem>
            <SelectItem value="low_stock">Low stock</SelectItem>
            <SelectItem value="out_of_stock">Out of stock</SelectItem>
          </SelectContent>
        </Select>
        <Select value={activeFilter} onValueChange={(v) => { setActiveFilter(v as ActiveStatus); clearSelection(); }} items={STATUS_ITEMS}>
          <SelectTrigger aria-label="Status filter"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={regulatoryFilter}
          onValueChange={(v) => { setRegulatoryFilter(v as "all" | "general_use" | "restricted_use"); clearSelection(); }}
          items={REGULATORY_ITEMS}
        >
          <SelectTrigger aria-label="Regulatory class filter"><SelectValue placeholder="Regulatory class" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All classes</SelectItem>
            <SelectItem value="general_use">General use</SelectItem>
            <SelectItem value="restricted_use">Restricted use</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <p className="text-xs text-muted-foreground">
        {exportFiltered ? "Export CSV downloads only the products matching the filters above." : "Export CSV downloads your whole catalog. Apply filters first to export only part of it."}
      </p>

      {selectedRows.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-4 py-2">
          <span className="text-sm text-muted-foreground">{selectedRows.length} selected</span>
          <Button size="sm" variant="outline" disabled={bulkBusy} onClick={() => void handleBulkAction("activate")}>
            Activate
          </Button>
          <Button size="sm" variant="outline" disabled={bulkBusy} onClick={() => void handleBulkAction("deactivate")}>
            Deactivate
          </Button>
          <Button size="sm" variant="outline" disabled={bulkBusy} onClick={() => void handleBulkAction("archive")}>
            Archive
          </Button>
        </div>
      )}

      <DataTable
        key={selectionEpoch}
        getRowId={(p) => p.id}
        columns={columns}
        data={filtered}
        isLoading={loading}
        enableRowSelection
        onRowSelectionChange={setSelectedRows}
        emptyState={{
          icon: Package,
          title: "No products match these filters",
          description: "Try adjusting or clearing your filters.",
        }}
      />
      {!loading && (
        <p className="text-xs text-muted-foreground">
          {activeCount} active / {totalCount} total
        </p>
      )}

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              If this product has never been ordered it will be permanently deleted. If it has order history it
              will be archived instead — products with orders can never be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleteTarget && void handleDelete(deleteTarget)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
