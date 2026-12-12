"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { SafeImg } from "@/components/dashboard/SafeImg";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import type { PrefetchedList } from "@/lib/dashboard/prefetch-list";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "@/lib/toast";
import {
  Package,
  PackageX,
  TriangleAlert,
  Loader2,
  X,
  ImageOff,
  Upload,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { downloadCsv } from "./import/CsvDownload";
import { RevealGroup, RevealItem, StatusPill, FOCUS_RING, formatCount } from "./catalog-ui";
import { formatMoney, formatMinor } from "@/lib/orders/money";
import { centsToMinor } from "@/lib/products/stock-value";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { isLowStock, resolveLowStockThreshold } from "@/lib/low-stock";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/shared/NativeSelect";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

// `items` on each filter Select: without it Base UI's closed trigger renders the raw VALUE
// ("all", "in_stock", a category cuid) instead of the option's label.
const STOCK_ITEMS = [
  { value: "all", label: "All stock" },
  { value: "in_stock", label: "In stock" },
  { value: "low_stock", label: "Low stock" },
  { value: "out_of_stock", label: "Out of stock" },
];
const STATUS_TABS: { value: "all" | "active" | "inactive" | "archived"; label: string }[] = [
  { value: "all", label: "All" },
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

// Built-in quick views (a view is just a URL query); named views are saved per browser by SavedViews.
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Low stock", query: "stock=low_stock" },
  { name: "Out of stock", query: "stock=out_of_stock" },
  { name: "Restricted use", query: "regulatory=restricted_use" },
  { name: "Highest price first", query: "sort=price&dir=desc" },
  { name: "Inactive only", query: "status=inactive" },
];

type StockValueRow = { currency: string; cents: string; products: number };

interface CategoryOption {
  id: string;
  name: string;
}

type StockStatus = "all" | "in_stock" | "low_stock" | "out_of_stock";
type ActiveStatus = "all" | "active" | "inactive" | "archived";

/** Thumbnail with a graceful fallback when the image URL fails to load (CSP block, 404). */
function ProductThumb({ src }: { src?: string }) {
  return (
    <SafeImg
      src={src}
      deliveryWidth={44}
      loading="lazy"
      className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-border"
      fallback={
        <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground ring-1 ring-border">
          <ImageOff className="size-4" aria-hidden />
        </div>
      }
    />
  );
}

function statusOf(p: ProductRow): "active" | "inactive" | "archived" {
  if (p.archivedAt) return "archived";
  return p.isActive ? "active" : "inactive";
}

const STATUS_TONE = { active: "success", inactive: "neutral", archived: "danger" } as const;
const STATUS_LABEL = { active: "Active", inactive: "Inactive", archived: "Archived" } as const;

// initialCategoryId: seeded from `/dashboard/products?category={id}` — the link 6.3's
// delete-blocked dialog sends the tenant to. Without it the page silently ignored the query param
// and showed every product, defeating the "go reassign/archive these" resolution path.
export function ProductsListClient({ initialCategoryId, initialStockFilter, initial = null }: { initialCategoryId?: string; initialStockFilter?: "low_stock"; initial?: PrefetchedList | null } = {}) {
  const router = useRouter();
  // Filters, search, sort and paging live in the URL (?page=&pageSize=&q=&sort=&dir=&status=&category=&stock=&regulatory=),
  // so a refresh, back/forward or shared link restores the view. The legacy ?category= / ?stock=low_stock deep links
  // (delete-blocked dialog, low-stock banner) are the same keys, so `initialCategoryId` / `initialStockFilter` are
  // already reflected in the URL state.
  void initialCategoryId;
  void initialStockFilter;
  const list = useUrlList({ sorts: ["name", "price", "stock"], statuses: ["active", "inactive", "archived"], defaultSort: null, extraKeys: ["category", "stock", "regulatory"] });
  const search = list.q;
  const categoryFilter = list.extra.category || "all";
  const stockFilter: StockStatus = (["in_stock", "low_stock", "out_of_stock"] as const).find((s) => s === list.extra.stock) ?? "all";
  const regulatoryFilter: "all" | "general_use" | "restricted_use" = list.extra.regulatory === "general_use" || list.extra.regulatory === "restricted_use" ? list.extra.regulatory : "all";
  const activeFilter: ActiveStatus = (list.status as ActiveStatus | null) ?? "all";

  // Server-first first page: when the server rendered this exact view (same query string) its response seeds the state and the
  // first client fetch is skipped. Any later change (filter, page, sort) fetches through the API as before.
  const seed = initial && initial.query === list.queryString ? (initial.body as { products?: ProductRow[]; total?: number; counts?: { all: number; active: number; inactive: number; archived: number }; categories?: CategoryOption[]; defaultLowStockThreshold?: number; stockValue?: StockValueRow[] }) : null;
  const skipFirstFetch = useRef(!!seed);
  const [loading, setLoading] = useState(!seed);
  const [refetching, setRefetching] = useState(false);
  const [products, setProducts] = useState<ProductRow[]>(seed?.products ?? []);
  const [total, setTotal] = useState(seed ? (typeof seed.total === "number" ? seed.total : (seed.products ?? []).length) : 0);
  const [counts, setCounts] = useState(seed?.counts ?? { all: 0, active: 0, inactive: 0, archived: 0 });
  const [categories, setCategories] = useState<CategoryOption[]>(seed?.categories ?? []);
  const [stockValue, setStockValue] = useState<StockValueRow[]>(seed?.stockValue ?? []);
  const [exporting, setExporting] = useState(false);
  const [defaultLowStockThreshold, setDefaultLowStockThreshold] = useState(seed?.defaultLowStockThreshold ?? 5);
  const latestReq = useRef(0);
  const queryRef = useRef(list.queryString);
  useEffect(() => { queryRef.current = list.queryString; }, [list.queryString]);

  const [selectedRows, setSelectedRows] = useState<ProductRow[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [restockTarget, setRestockTarget] = useState<ProductRow | null>(null);
  const restockNameRef = useRef(""); // survives the state reset on close so focus can return to that row's menu
  const [restockValue, setRestockValue] = useState("");
  const [restockSaving, setRestockSaving] = useState(false);
  const [restockExpected, setRestockExpected] = useState<number | null>(null);
  const [restockConflict, setRestockConflict] = useState<number | null>(null);
  const [restockReason, setRestockReason] = useState("count"); // F-1307: why the stock changed
  const [restockNote, setRestockNote] = useState("");
  const [stockHistory, setStockHistory] = useState<{ id: string; delta: number; balanceAfter: number; reason: string; note: string | null; actorName: string | null; createdAt: string }[] | null>(null);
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
    const reqId = ++latestReq.current;
    setRefetching(true);
    try {
      const res = await fetch(`/api/dashboard/products?${queryRef.current}`);
      const body = await res.json().catch(() => null);
      if (reqId !== latestReq.current) return; // superseded by a newer filter / page change
      // A failed fetch must NOT fall through to `products = []` — that would render the
      // brand-new-tenant "No products yet" empty state for a tenant that has a full catalog.
      if (!res.ok || !body) throw new Error("load_failed");
      setProducts(body.products ?? []);
      setTotal(typeof body.total === "number" ? body.total : (body.products ?? []).length);
      if (body.counts) setCounts(body.counts);
      setCategories(body.categories ?? []);
      setStockValue(body.stockValue ?? []);
      setDefaultLowStockThreshold(body.defaultLowStockThreshold ?? 5);
      setLoadError(false);
    } catch {
      if (reqId !== latestReq.current) return;
      setLoadError(true);
      toast.error("Could not load products.");
    } finally {
      if (reqId === latestReq.current) {
        setLoading(false);
        setRefetching(false);
      }
    }
  }

  // Previous rows stay mounted while the next page loads (no flash of the skeleton after the first load).
  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
     
  }, [list.queryString]);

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

  // Filtering, sorting and paging happen on the server (same predicates as before, incl. the low-stock rule).
  const filtered = products;

  // Archive is never one click: it hides products from the storefront and clears their dosage setup, so it
  // always goes through this confirmation (row menu and bulk bar alike).
  const [pendingArchive, setPendingArchive] = useState<ProductRow[] | null>(null);

  async function handleBulkAction(action: "activate" | "deactivate" | "archive" | "restore", rows: ProductRow[] = selectedRows) {
    if (rows.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/dashboard/products/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: rows.map((r) => r.id), action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(
        action === "archive"
          ? `${body.updatedCount} product${body.updatedCount === 1 ? "" : "s"} archived. You can restore them from the Archived tab.`
          : action === "restore"
            ? `${body.updatedCount} product${body.updatedCount === 1 ? "" : "s"} restored as inactive.`
            : `${body.updatedCount} product${body.updatedCount === 1 ? "" : "s"} updated.`
      );
      if (body.skippedRestricted > 0) {
        toast.warning(
          `${body.skippedRestricted} restricted-use product${body.skippedRestricted === 1 ? " was" : "s were"} not activated — upload an approved label document first.`
        );
      }
      clearSelection();
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Bulk action failed."));
    } finally {
      setBulkBusy(false);
    }
  }

  // Row-level "Archive" ALWAYS archives (reversible-in-data, never destroys anything) via the bulk
  // route with a single id. Permanent deletion is a SEPARATE, confirmed "Delete" action below —
  // previously "Archive" called the DELETE route directly, which silently and irreversibly
  // hard-deleted any product without order history, with no confirmation.
  async function handleRowAction(product: ProductRow, action: "deactivate" | "activate" | "archive" | "restore") {
    if (bulkBusy) return; // one catalog write at a time: no double submit from a fast second click
    setBulkBusy(true);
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
        action === "activate"
          ? "Product activated."
          : action === "deactivate"
            ? "Product deactivated."
            : action === "restore"
              ? "Product restored as inactive. Review it, then activate it when you are ready."
              : "Product archived. You can restore it from the Archived tab."
      );
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Action failed."));
    } finally {
      setBulkBusy(false);
    }
  }

  // DELETE route: hard-deletes only when there is zero order history, otherwise archives instead
  // (never overridable). Two DISTINCT toasts so the tenant knows which actually happened.
  async function handleDelete(product: ProductRow) {
    setDeleteTarget(null);
    if (bulkBusy) return;
    setBulkBusy(true);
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
      toast.error(apiErrorMessage(err, "Action failed."));
    } finally {
      setBulkBusy(false);
    }
  }

  function openRestock(product: ProductRow) {
    setRestockValue(String(product.stock));
    setRestockExpected(product.stock);
    setRestockConflict(null);
    setRestockReason("count");
    setRestockNote("");
    setStockHistory(null);
    void fetch(`/api/dashboard/products/${product.id}/stock-history`).then((r) => (r.ok ? r.json() : null)).then((b) => setStockHistory(b?.movements?.slice(0, 8) ?? [])).catch(() => setStockHistory([]));
    restockNameRef.current = product.name;
    setRestockTarget(product);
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
        body: JSON.stringify({ stock: parsedValue, reason: restockReason, ...(restockNote.trim() ? { note: restockNote.trim() } : {}), ...(restockExpected !== null ? { expectedStock: restockExpected } : {}) }),
      });
      const body = await res.json().catch(() => null);
      if (res.status === 409 && body?.error === "stock_changed" && typeof body.stock === "number") {
        // Someone else (or an order) changed stock: show the current value, adopt it as the new
        // baseline and let the user re-confirm instead of silently overwriting.
        setRestockExpected(body.stock);
        setRestockConflict(body.stock);
        return;
      }
      if (!res.ok) throw parseApiError(body);
      toast.success("Stock updated.");
      setRestockTarget(null);
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not update stock."));
    } finally {
      setRestockSaving(false);
    }
  }

  const columns = useMemo<ColumnDef<ProductRow, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Product",
        cell: ({ row }) => {
          const p = row.original;
          const needsDosage = p.hasDosageConfig === false && p.isActive && !p.archivedAt;
          return (
            <div className="flex min-w-0 items-center gap-3">
              <ProductThumb src={p.images[0]} />
              <div className="min-w-0">
                <Link href={`/dashboard/products/${p.id}/edit`} title={p.name} className={`block max-w-[12rem] truncate rounded xl:max-w-[18rem] font-medium text-foreground hover:text-primary-ink hover:underline ${FOCUS_RING}`}>
                  {p.name}
                </Link>
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="max-w-[10rem] truncate">{categoryNameById.get(p.categoryId) ?? "Uncategorised"}</span>
                  {needsDosage && (
                    <Badge
                      render={<Link href={`/dashboard/dosage-calculator/products?highlight=${p.id}`} />}
                      className="relative h-5 min-h-0! shrink-0 overflow-visible whitespace-nowrap rounded-sm bg-warning/15 px-1.5 text-xs font-normal leading-none text-warning-ink after:absolute after:-inset-1 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      No dosage config
                    </Badge>
                  )}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "price",
        header: "Price",
        meta: { numeric: true },
        cell: ({ row }) => <span className="whitespace-nowrap font-mono font-medium tabular-nums">{formatMoney(row.original.price, row.original.currency)}</span>,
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
          // Module 9.3: the dosage nudge lives on the name cell's category line so the stock cell stays one line (uniform row height).
          const dot = p.stock === 0 ? "bg-destructive" : isLow ? "bg-warning" : "bg-success";
          return (
            <span className="flex flex-col items-end gap-1">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span aria-hidden className={`size-2 rounded-full ${dot}`} />
                <span className="font-mono font-medium">{formatCount(p.stock)}</span>
                {p.stock === 0 && <span className="text-xs text-destructive">Out</span>}
                {isLow && p.stock > 0 && (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger tabIndex={0} render={<span className="inline-flex items-center gap-1 rounded-sm text-xs text-warning-ink outline-none focus-visible:ring-2 focus-visible:ring-ring" />}>
                        <TriangleAlert className="size-3.5" aria-hidden />
                        Low
                      </TooltipTrigger>
                      <TooltipContent>Below threshold ({threshold})</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </span>
            </span>
          );
        },
      },
      {
        id: "regulatoryClass",
        header: "Regulatory",
        meta: { className: "hidden xl:table-cell" },
        cell: ({ row }) => {
          const isRestricted = row.original.regulatoryClass === "restricted_use";
          if (!isRestricted) return <span className="text-sm text-muted-foreground">General use</span>;
          return (
            <StatusPill tone={isRestricted ? "warning" : "neutral"} dot={false}>
              {isRestricted ? "Restricted use" : "General use"}
            </StatusPill>
          );
        },
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = statusOf(row.original);
          // Inline status chip: click to show only products in this status (toggle).
          return (
            <button
              type="button"
              aria-pressed={activeFilter === status}
              aria-label={`Filter by status: ${STATUS_LABEL[status]}`}
              title={activeFilter === status ? "Clear this status filter" : `Show only ${STATUS_LABEL[status].toLowerCase()} products`}
              onClick={() => { list.set({ status: activeFilter === status ? null : status }); clearSelection(); }}
              className={cn("inline-flex items-center rounded-full outline-none transition-shadow hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none max-md:-my-2.5 max-md:py-2.5", activeFilter === status && "ring-2 ring-primary-ink/40")}
            >
              <StatusPill tone={STATUS_TONE[status]} className="pointer-events-none">{STATUS_LABEL[status]}</StatusPill>
            </button>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- list.set is stable per URL; activeFilter drives the status chip state
    [categoryNameById, defaultLowStockThreshold, activeFilter]
  );

  async function copyText(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error(`Couldn't copy the ${what.toLowerCase()}.`);
    }
  }
  const rowActions = (p: ProductRow): RowAction[] => {
    const status = statusOf(p);
    const acts: RowAction[] = [
      { label: "Edit product", href: `/dashboard/products/${p.id}/edit` },
      { label: "Update stock", onSelect: () => openRestock(p), disabled: status === "archived" },
      { label: "Copy product name", onSelect: () => void copyText(p.name, "Product name") },
    ];
    if (status !== "archived") {
      acts.push({ label: p.isActive ? "Deactivate" : "Activate", onSelect: () => void handleRowAction(p, p.isActive ? "deactivate" : "activate"), disabled: bulkBusy, separatorBefore: true });
      acts.push({ label: "Archive", onSelect: () => setPendingArchive([p]), disabled: bulkBusy });
    } else {
      acts.push({ label: "Restore", onSelect: () => void handleRowAction(p, "restore"), disabled: bulkBusy, separatorBefore: true });
    }
    acts.push({ label: "Delete", onSelect: () => setDeleteTarget(p), destructive: true, disabled: bulkBusy, separatorBefore: true });
    return acts;
  };

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      await downloadCsv(exportHref, "products-export.csv", "product export");
    } finally {
      setExporting(false);
    }
  }

  // Module 12.1: the export route takes the same filters as this list.
  const exportParams = new URLSearchParams();
  if (search.trim()) exportParams.set("search", search.trim());
  if (categoryFilter !== "all") exportParams.set("category", categoryFilter);
  if (stockFilter !== "all") exportParams.set("stock", stockFilter);
  if (activeFilter !== "all") exportParams.set("status", activeFilter);
  if (regulatoryFilter !== "all") exportParams.set("regulatory", regulatoryFilter);
  const exportHref = `/api/dashboard/products/export${exportParams.size ? `?${exportParams}` : ""}`;
  const exportFiltered = exportParams.size > 0;

  const totalCount = counts.all;
  const activeCount = counts.active;
  const chips: FilterChip[] = [];
  if (search) chips.push({ key: "q", label: "Search", value: search });
  if (activeFilter !== "all") chips.push({ key: "status", label: "Status", value: STATUS_TABS.find((t) => t.value === activeFilter)?.label ?? activeFilter });
  if (categoryFilter !== "all") chips.push({ key: "category", label: "Category", value: categoryNameById.get(categoryFilter) ?? "Unknown category" });
  if (stockFilter !== "all") chips.push({ key: "stock", label: "Stock", value: STOCK_ITEMS.find((s) => s.value === stockFilter)?.label ?? stockFilter });
  if (regulatoryFilter !== "all") chips.push({ key: "regulatory", label: "Regulatory", value: REGULATORY_ITEMS.find((s) => s.value === regulatoryFilter)?.label ?? regulatoryFilter });
  const busy = refetching || list.pending;
  // Stock value (price x stock of active products) from the server's integer cents; shown only for a single-currency catalog.
  const stockValueText = stockValue.length === 1 ? formatMinor(centsToMinor(stockValue[0].cents, stockValue[0].currency), stockValue[0].currency) : "";

  if (!loading && loadError && totalCount === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader className="pb-0" title="Products" description="Your storefront catalog." />
        <ListErrorPanel noun="products" onRetry={() => load()} />
      </div>
    );
  }

  // Brand-new tenant: zero products at all — 6.2's "add first product" prompt.
  if (!loading && totalCount === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader className="pb-0" title="Products" description="Your storefront catalog." />
        <EmptyState
          icon={Package}
          title="No products yet"
          description="Add your first product to start building your storefront catalog."
          action={{ label: "Add product", onClick: () => router.push("/dashboard/products/new") }}
          secondaryAction={{ label: "Import from CSV", onClick: () => router.push("/dashboard/products/import") }}
        />
      </div>
    );
  }

  // All-archived: products exist, none active (and none merely inactive-but-not-archived —
  // per the spec's trigger condition COUNT(archivedAt IS NULL) === 0).
  const liveCount = counts.active + counts.inactive;
  if (!loading && totalCount > 0 && liveCount === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader className="pb-0" title="Products" description="Your storefront catalog." />
        <EmptyState
          icon={PackageX}
          title="All products archived"
          description="All products archived — your catalog is currently empty on the storefront."
          action={{ label: "Add product", onClick: () => router.push("/dashboard/products/new") }}
          secondaryAction={{ label: "Import from CSV", onClick: () => router.push("/dashboard/products/import") }}
        />
      </div>
    );
  }

  return (
    <RevealGroup className="flex min-w-0 flex-col gap-4">
      <RevealItem>
        <PageHeader
          className="pb-0"
          title="Products"
          description={loading ? "Loading your catalog…" : `${formatCount(activeCount)} active of ${formatCount(totalCount)} ${totalCount === 1 ? "product" : "products"} in your catalog.`}
          actions={
            <>
              <Button render={<Link href="/dashboard/products/import" />} nativeButton={false} variant="outline" className="min-h-11">
                <Upload className="size-4" aria-hidden /> Import CSV
              </Button>
              <Button render={<Link href="/dashboard/products/new" />} nativeButton={false} className="min-h-11">
                <Plus className="size-4" aria-hidden /> Add product
              </Button>
            </>
          }
        />
      </RevealItem>

      <RevealItem className="flex flex-col gap-3">
        <div role="group" aria-label="Filter by status" className="flex w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1 sm:w-fit">
          {STATUS_TABS.map((t) => {
            const count = counts[t.value];
            const on = activeFilter === t.value;
            return (
              <button
                key={t.value}
                type="button"
                aria-pressed={on}
                onClick={() => { list.set({ status: t.value === "all" ? null : t.value }); clearSelection(); }}
                className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors motion-reduce:transition-none sm:min-h-8 ${FOCUS_RING} ${on ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                {t.label}
                <span className={`rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-primary/10 text-primary-ink" : "bg-background/60"}`}>{loading ? "–" : formatCount(count)}</span>
              </button>
            );
          })}
        </div>

        <FilterBar aria-label="Product filters">
          <FilterField label="Product" grow>
          <div className="w-full" onChangeCapture={clearSelection}>
            <UrlSearchField list={list} label="Search products by name" placeholder="Search by name…" />
          </div>
          </FilterField>
          <FilterField half label="Category">
          <Select value={categoryFilter} onValueChange={(v) => { list.set({ category: v === "all" ? null : (v as string) }); clearSelection(); }} items={categoryItems}>
            <SelectTrigger aria-label="Category filter" className="min-h-11 sm:min-h-9"><SelectValue placeholder="Category" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          </FilterField>
          <FilterField half label="Stock">
          <Select value={stockFilter} onValueChange={(v) => { list.set({ stock: v === "all" ? null : (v as string) }); clearSelection(); }} items={STOCK_ITEMS}>
            <SelectTrigger aria-label="Stock status filter" className="min-h-11 sm:min-h-9"><SelectValue placeholder="Stock status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All stock</SelectItem>
              <SelectItem value="in_stock">In stock</SelectItem>
              <SelectItem value="low_stock">Low stock</SelectItem>
              <SelectItem value="out_of_stock">Out of stock</SelectItem>
            </SelectContent>
          </Select>
          </FilterField>
          <FilterField label="Regulatory" className="max-sm:w-full">
          <Select
            value={regulatoryFilter}
            onValueChange={(v) => { list.set({ regulatory: v === "all" ? null : (v as string) }); clearSelection(); }}
            items={REGULATORY_ITEMS}
          >
            <SelectTrigger aria-label="Regulatory class filter" className="min-h-11 sm:min-h-9"><SelectValue placeholder="Regulatory class" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All classes</SelectItem>
              <SelectItem value="general_use">General use</SelectItem>
              <SelectItem value="restricted_use">Restricted use</SelectItem>
            </SelectContent>
          </Select>
          </FilterField>
          {exportFiltered && (
            <Button
              variant="ghost"
              className={`min-h-11 text-muted-foreground sm:min-h-9 ${FOCUS_RING}`}
              onClick={() => { list.clearFilters(); clearSelection(); }}
            >
              <X className="size-4" aria-hidden /> Clear filters
            </Button>
          )}
        </FilterBar>
        <FilterChips
          chips={chips}
          onRemove={(k) => { list.set({ [k]: null }); clearSelection(); }}
          onClearAll={() => { list.clearFilters(); clearSelection(); }}
        />
        <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 px-1 text-xs text-muted-foreground tabular-nums" aria-live="polite">
          <span>{exportFiltered ? `Showing ${formatCount(total)} of ${formatCount(totalCount)} products` : `${formatCount(totalCount)} products`}</span>
          {stockValueText && <span title="Selling price times stock. Cost-based valuation is not shown yet.">Retail value of active stock <strong className="ml-1 text-sm font-semibold text-foreground">{stockValueText}</strong></span>}
        </p>
      </RevealItem>

      {selectedRows.length > 0 && (
        <div role="region" aria-label="Bulk actions" className="sticky bottom-4 z-20 mx-auto flex w-full max-w-xl flex-wrap items-center gap-2 rounded-xl border border-primary-ink/25 bg-card px-4 py-2.5 shadow-lg shadow-[inset_3px_0_0_var(--primary-ink)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
          <span className="mr-auto inline-flex items-center gap-2 text-sm font-semibold" role="status" aria-live="polite"><span className="inline-flex min-w-6 items-center justify-center rounded-md bg-primary px-1.5 py-0.5 text-xs tabular-nums text-primary-foreground">{formatCount(selectedRows.length)}</span>selected</span>
          <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" disabled={bulkBusy} onClick={() => void handleBulkAction("activate")}>
            Activate
          </Button>
          <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" disabled={bulkBusy} onClick={() => void handleBulkAction("deactivate")}>
            Deactivate
          </Button>
          <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" disabled={bulkBusy} onClick={() => setPendingArchive(selectedRows)}>
            Archive
          </Button>
          <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-8" onClick={clearSelection} aria-label="Clear selection">
            <X className="size-4" aria-hidden />
          </Button>
        </div>
      )}

      <RevealItem>
      {loadError && !loading ? (
        <ListErrorPanel noun="products" onRetry={() => load()} />
      ) : (
      <DataTable
        key={selectionEpoch}
        getRowId={(p) => p.id}
        columns={columns}
        data={filtered}
        isLoading={loading}
        isFiltered={exportFiltered}
        toolbar
        rowActions={rowActions}
        rowLabel={(p) => p.name}
        exportAll={{ onExport: exportCsv, busy: exporting, disabled: loading || total === 0, label: "Export CSV" }}
        toolbarStart={<SavedViews storageKey="products" presets={VIEW_PRESETS} apply={list.apply} />}
        onClearFilters={() => list.clearFilters()}
        enableRowSelection
        onRowSelectionChange={setSelectedRows}
        pageSize={list.pageSize}
        totalCount={total}
        aria-label="Products"
        server={{
          footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={busy} />,
          sort: list.sorting,
          onSortChange: (s) => { list.setSorting(s); clearSelection(); },
          busy,
        }}
        emptyState={{
          icon: Package,
          title: "No products match these filters",
          description: "Try adjusting or clearing your filters.",
        }}
      />
      )}
      </RevealItem>

      <Dialog open={restockTarget !== null} onOpenChange={(open) => !open && !restockSaving && setRestockTarget(null)}>
        <DialogContent
          className="sm:max-w-sm"
          // The dialog opens from a row-menu item (the menu has closed by then), so return focus to that row's kebab instead of <body>.
          finalFocus={() => Array.from(document.querySelectorAll<HTMLElement>("button[aria-label^='Actions for ']")).find((b) => b.getAttribute("aria-label") === `Actions for ${restockNameRef.current}`) ?? true}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (restockTarget && !restockSaving) void saveRestock(restockTarget.id);
            }}
          >
            <DialogHeader>
              <DialogTitle className="[overflow-wrap:anywhere]">Update stock</DialogTitle>
              <DialogDescription className="[overflow-wrap:anywhere]">{restockTarget?.name}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="restock-value" className="text-sm font-medium">Units in stock</label>
              <Input
                id="restock-value"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={restockValue}
                onChange={(e) => setRestockValue(e.target.value)}
                className="min-h-11 tabular-nums sm:min-h-9"
                aria-describedby={restockConflict !== null ? "restock-conflict" : undefined}
                autoFocus
              />
              <label htmlFor="restock-reason" className="mt-2 text-sm font-medium">Reason</label>
              <NativeSelect id="restock-reason" value={restockReason} onChange={(e) => setRestockReason(e.target.value)} wrapperClassName="w-full">
                <option value="count">Stock count</option>
                <option value="restock">Received a shipment</option>
                <option value="correction">Correction</option>
                <option value="damage">Damaged</option>
                <option value="theft">Lost or stolen</option>
                <option value="expired">Expired</option>
                <option value="returned">Returned by customer</option>
                <option value="other">Other</option>
              </NativeSelect>
              <label htmlFor="restock-note" className="mt-2 text-sm font-medium">Note (optional)</label>
              <Input id="restock-note" value={restockNote} maxLength={200} onChange={(e) => setRestockNote(e.target.value)} className="min-h-11 sm:min-h-9" />
              {stockHistory && stockHistory.length > 0 && (
                <div className="mt-3 text-xs text-muted-foreground" aria-label="Recent stock changes">
                  <p className="mb-1 font-medium text-foreground">Recent changes</p>
                  <ul className="space-y-0.5">
                    {stockHistory.map((m) => (
                      <li key={m.id} className="flex justify-between gap-2"><span>{new Date(m.createdAt).toLocaleDateString()} · {m.reason.replace("_", " ")}{m.note ? ` (${m.note})` : ""}</span><span className="tabular-nums">{m.delta > 0 ? "+" : ""}{m.delta} → {m.balanceAfter}</span></li>
                    ))}
                  </ul>
                </div>
              )}
              {restockConflict !== null && (
                <p role="alert" id="restock-conflict" className="text-xs text-destructive">
                  Stock changed while you were editing; it is now {formatCount(restockConflict)}. Check your value and press Save again to confirm.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" className="min-h-11 sm:min-h-8" onClick={() => setRestockTarget(null)} disabled={restockSaving}>Cancel</Button>
              <Button type="submit" className="min-h-11 sm:min-h-8" disabled={restockSaving} aria-busy={restockSaving}>
                {restockSaving ? (<><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /><span className="sr-only">Saving</span></>) : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={pendingArchive !== null} onOpenChange={(open) => !open && setPendingArchive(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Archive {pendingArchive && pendingArchive.length === 1 ? `“${pendingArchive[0].name}”` : `${pendingArchive?.length ?? 0} products`}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Archived products disappear from your storefront and their dosage setup is cleared. Bundles that contain them are flagged
              for attention. Order history is kept, and you can restore a product later from the Archived tab (it comes back inactive).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const rows = pendingArchive ?? [];
                setPendingArchive(null);
                if (rows.length === 1 && selectedRows.length !== 1) void handleRowAction(rows[0], "archive");
                else void handleBulkAction("archive", rows);
              }}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
              Delete product
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </RevealGroup>
  );
}
