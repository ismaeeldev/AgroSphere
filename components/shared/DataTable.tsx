"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
  type VisibilityState,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import type { LucideIcon } from "lucide-react";
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Download, Loader2, RotateCcw, X } from "lucide-react";
import { tableToCsv } from "@/lib/dashboard/table-export";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import { TableRowSkeleton } from "@/components/shared/LoadingSkeleton";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { MobileCards, MobileCardSkeleton, MobileSortBar, type MobileRole } from "@/components/shared/DataTableCards";
import { PaginationView } from "@/components/dashboard/lists/UrlPagination";
import { RowMenu, type RowAction } from "@/components/shared/DataTableRowMenu";
import { MIN_COL_WIDTH, useColumnWidths } from "@/components/shared/useColumnWidths";

export type { RowAction };

const SELECTION_COLUMN_ID = "__selection";
const ACTIONS_COLUMN_ID = "actions";
const DENSITY_KEY = "agro.dt.density.";

function buildSelectionColumn<TData>(): ColumnDef<TData, unknown> {
  return {
    id: SELECTION_COLUMN_ID,
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected()}
        indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all rows"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Select row"
      />
    ),
    enableSorting: false,
  };
}

declare module "@tanstack/react-table" {
  interface ColumnMeta<TData, TValue> {
    numeric?: boolean;
    /** Extra classes for this column's header AND body cells (e.g. a sticky trailing actions column). */
    className?: string;
    /** Card view (below md): how this column appears. Default: first column title, status-like badge, next four fields, id "actions" -> actions menu. */
    mobile?: MobileRole;
  }
}

export interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  isLoading?: boolean;
  emptyState: {
    icon: LucideIcon;
    title: string;
    description?: string;
    action?: { label: string; onClick?: () => void; href?: string };
  };
  /** True when search/filters are active: a zero-row result shows the filtered empty state instead. */
  isFiltered?: boolean;
  /** Shown when isFiltered and no rows. Defaults to "No results" with a Clear filters action if onClearFilters is set. */
  filteredEmptyState?: { title?: string; description?: string };
  onClearFilters?: () => void;
  /** Server-side total (for footers like "1-25 of 240"). Defaults to the row count of `data`. */
  totalCount?: number;
  /** Accessible table name. */
  "aria-label"?: string;
  /** Constrain height so the sticky header sticks inside the table (e.g. "max-h-[70vh]"). */
  scrollClassName?: string;
  enableRowSelection?: boolean;
  onRowSelectionChange?: (selectedRows: TData[]) => void;
  /** Stable row identity for selection. Without it selection is keyed by row INDEX, so a
   * filtered/reloaded `data` array silently moves the checkmark onto a different record. */
  getRowId?: (row: TData) => string;
  pageSize?: number;
  /** Dashboard refinement (opt-in): density toggle + column-visibility menu above the table. */
  toolbar?: boolean;
  /** Dashboard: first/prev/next/last + page-size footer even when the toolbar is off (small tables). Shown only when there is more than one page or more than 10 rows. */
  richFooter?: boolean;
  /** Dashboard refinement (opt-in): rendered in a bulk-selection bar while rows are selected (needs enableRowSelection). */
  bulkActions?: (selectedRows: TData[]) => ReactNode;
  /** Warm error state with a retry action, shown instead of rows. */
  error?: { message?: string; cause?: unknown; onRetry?: () => void | Promise<unknown> } | null;
  /**
   * Server-side mode (dashboard lists): rows are already one page, so sorting and paging are NOT done here.
   * `footer` replaces the built-in pagination (use UrlPagination); `sort` + `onSortChange` drive the aria-sort
   * headers from the URL. `busy` dims the previous rows while the next page loads.
   */
  /** Below md render each row as a card instead of a horizontally scrolling table (default off; the dashboard wrapper turns it on). */
  mobileCards?: boolean;
  /** Custom card body (replaces the derived title/badge/fields layout; selection checkbox and actions stay). */
  renderMobileCard?: (row: TData) => ReactNode;
  server?: { footer: ReactNode; sort: SortingState; onSortChange: (next: SortingState) => void; busy?: boolean };
  /** Trailing kebab menu per row (and per mobile card). `rowLabel` names the row for the trigger's accessible name. */
  rowActions?: (row: TData) => RowAction[];
  rowLabel?: (row: TData) => string;
  /**
   * Export CSV of EVERY row matching the current filters (server-side lists). Without it a server-paged table can only
   * export the page on screen, so its button says "Export page CSV".
   */
  exportAll?: { onExport: () => void | Promise<unknown>; busy?: boolean; disabled?: boolean; label?: string };
  /** Left side of the toolbar (saved views, counts). */
  toolbarStart?: ReactNode;
  /** Drag/keyboard column resizing on md+ (toolbar tables). Default on; widths persist per table label. */
  resizable?: boolean;
}

type Density = "compact" | "default" | "comfortable";
const DENSITY_LABEL: Record<Density, string> = { compact: "Compact", default: "Default", comfortable: "Comfortable" };

export function DataTable<TData>({
  columns,
  data,
  isLoading = false,
  emptyState,
  enableRowSelection = false,
  onRowSelectionChange,
  getRowId,
  pageSize = 10,
  isFiltered = false,
  filteredEmptyState,
  onClearFilters,
  totalCount,
  "aria-label": ariaLabel,
  scrollClassName,
  toolbar = false,
  richFooter = false,
  bulkActions,
  error = null,
  server,
  mobileCards = false,
  renderMobileCard,
  rowActions,
  rowLabel,
  exportAll,
  toolbarStart,
  resizable = true,
}: DataTableProps<TData>) {
  const storageKey = ariaLabel ? ariaLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-") : null;
  const [density, setDensityState] = useState<Density>("default");
  // Density is a per-table preference: read after mount (SSR renders "default"), written on change. It drives the
  // [data-density] tokens (--row-h / --cell-py) on the table root.
  useEffect(() => {
    if (!storageKey) return;
    try {
      const v = window.localStorage.getItem(DENSITY_KEY + storageKey);
      if (v === "compact" || v === "comfortable") setDensityState(v);
    } catch { /* storage unavailable */ }
  }, [storageKey]);
  const setDensity = (d: Density) => {
    setDensityState(d);
    if (!storageKey) return;
    try { if (d === "default") window.localStorage.removeItem(DENSITY_KEY + storageKey); else window.localStorage.setItem(DENSITY_KEY + storageKey, d); } catch { /* ignore */ }
  };
  const canResize = resizable && toolbar;
  const { widths, setWidths, commit, reset, custom } = useColumnWidths(canResize ? storageKey : null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [localSorting, setLocalSorting] = useState<SortingState>([]);
  const sorting = server ? server.sort : localSorting;
  const setSorting = (u: SortingState | ((o: SortingState) => SortingState)) => {
    const next = typeof u === "function" ? u(sorting) : u;
    if (server) server.onSortChange(next);
    else setLocalSorting(next);
  };
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  // react-table's flexRender mounts a function cell as a COMPONENT, so a column whose `cell` is a new function on every render
  // remounts its whole subtree each time the parent renders (an open row menu closed itself, a focused checkbox lost focus on
  // every refetch). Both generated columns are therefore memoised, and the latest row-action callbacks are read through refs.
  const rowActionsRef = useRef(rowActions);
  const rowLabelRef = useRef(rowLabel);
  rowActionsRef.current = rowActions;
  rowLabelRef.current = rowLabel;
  const hasRowActions = !!rowActions;
  const actionsColumn = useMemo<ColumnDef<TData, unknown> | null>(
    () =>
      hasRowActions
        ? {
            id: ACTIONS_COLUMN_ID,
            header: () => <span className="sr-only">Actions</span>,
            enableSorting: false,
            enableHiding: false,
            enableResizing: false,
            meta: { className: "w-14 text-right", mobile: "actions" },
            cell: ({ row }) => <RowMenu actions={rowActionsRef.current?.(row.original) ?? []} label={`Actions for ${rowLabelRef.current ? rowLabelRef.current(row.original) : "this row"}`} />,
          }
        : null,
    [hasRowActions],
  );
  const selectionColumn = useMemo(() => buildSelectionColumn<TData>(), []);
  const tableColumns = useMemo(
    () => [...(enableRowSelection ? [selectionColumn] : []), ...columns, ...(actionsColumn ? [actionsColumn] : [])],
    [enableRowSelection, selectionColumn, columns, actionsColumn],
  );

  const table = useReactTable({
    data,
    columns: tableColumns,
    state: { sorting, rowSelection, columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    getRowId: getRowId ? (row) => getRowId(row) : undefined,
    enableRowSelection,
    onSortingChange: setSorting,
    onRowSelectionChange: (updater) => {
      const next = typeof updater === "function" ? updater(rowSelection) : updater;
      setRowSelection(next);
      if (onRowSelectionChange) {
        const selectedRows = table
          .getCoreRowModel()
          .rows.filter((row) => next[row.id])
          .map((row) => row.original);
        onRowSelectionChange(selectedRows);
      }
    },
    getCoreRowModel: getCoreRowModel(),
    ...(server
      ? { manualSorting: true, manualPagination: true }
      : { getSortedRowModel: getSortedRowModel(), getPaginationRowModel: getPaginationRowModel() }),
    initialState: { pagination: { pageSize } },
  });

  const rows = table.getRowModel().rows;
  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  // CSV of the visible columns and current rows (string headers only; values via the column accessor).
  const exportPageCsv = () => {
    const cols = table.getVisibleLeafColumns().filter((c) => c.id !== SELECTION_COLUMN_ID && typeof c.columnDef.header === "string");
    const csv = tableToCsv(cols.map((c) => c.columnDef.header as string), rows.map((r) => cols.map((c) => { const v = r.getValue(c.id); return v == null || typeof v === "object" ? "" : (v as string | number | boolean); })));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(ariaLabel ?? "table").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  // Resizing: widths live in state; a layout effect writes them through the CSSOM (col widths + fixed layout), so no
  // inline style attribute is ever rendered (CSP style-src has no 'unsafe-inline').
  const visibleIds = table.getVisibleLeafColumns().map((c) => c.id).join("|");
  useLayoutEffect(() => {
    const t = tableRef.current;
    if (!t) return;
    const cols = t.querySelectorAll<HTMLElement>("col[data-col]");
    if (!custom) {
      t.style.removeProperty("width");
      t.style.removeProperty("table-layout");
      cols.forEach((c) => c.style.removeProperty("width"));
      return;
    }
    let sum = 0;
    cols.forEach((c) => {
      const w = widths[c.dataset.col ?? ""] ?? 160;
      c.style.width = `${w}px`;
      sum += w;
    });
    t.style.tableLayout = "fixed";
    t.style.width = `${sum}px`;
  }, [widths, custom, visibleIds]);
  const measureWidths = useCallback((): Record<string, number> => {
    const out: Record<string, number> = {};
    tableRef.current?.querySelectorAll<HTMLElement>("thead th[data-col]").forEach((th) => { out[th.dataset.col ?? ""] = Math.round(th.getBoundingClientRect().width); });
    return out;
  }, []);
  const startResize = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const base = custom ? { ...measureWidths(), ...widths } : measureWidths();
    const startX = e.clientX;
    const startW = base[id] ?? 160;
    let latest = base;
    const move = (ev: PointerEvent) => { latest = { ...base, [id]: Math.max(MIN_COL_WIDTH, Math.round(startW + ev.clientX - startX)) }; setWidths(latest); };
    const up = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up); commit(latest); };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  const keyResize = (e: ReactKeyboardEvent<HTMLElement>, id: string) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? 48 : 16;
    const base = custom ? { ...measureWidths(), ...widths } : measureWidths();
    commit({ ...base, [id]: Math.max(MIN_COL_WIDTH, (base[id] ?? 160) + (e.key === "ArrowRight" ? step : -step)) });
  };
  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide() && c.id !== SELECTION_COLUMN_ID && typeof c.columnDef.header === "string");

  return (
    <div
      data-density={density === "default" ? undefined : density}
      className="overflow-hidden rounded-xl border bg-card shadow-xs data-[density=comfortable]:[--cell-py:1rem] data-[density=comfortable]:[--row-h:4rem]"
      aria-busy={server?.busy || undefined}
    >
      {toolbar && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/25 px-3 py-2">
          {toolbarStart && <div className="flex min-w-0 flex-wrap items-center gap-2">{toolbarStart}</div>}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <div role="group" aria-label="Row density" className="inline-flex max-md:hidden overflow-hidden rounded-lg border bg-background p-0.5 shadow-xs">
            {(Object.keys(DENSITY_LABEL) as Density[]).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={density === d}
                onClick={() => setDensity(d)}
                className={cn(
                  "min-h-11 rounded-md px-3 text-xs font-medium outline-none transition-colors duration-150 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:min-h-7",
                  density === d ? "bg-primary-ink/10 font-semibold text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--primary-ink)_22%,transparent)]" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {DENSITY_LABEL[d]}
              </button>
            ))}
          </div>
          {custom && (
            <button type="button" onClick={reset} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium text-muted-foreground shadow-xs outline-none transition-colors duration-150 hover:border-foreground/25 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:hidden motion-reduce:transition-none sm:min-h-8">
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset widths
            </button>
          )}
          {(rows.length > 0 || exportAll) && (
            <button
              type="button"
              onClick={exportAll ? () => void exportAll.onExport() : exportPageCsv}
              disabled={exportAll?.busy || exportAll?.disabled}
              aria-busy={exportAll?.busy || undefined}
              title={exportAll ? "Every row matching the current filters" : server ? "Only the rows on this page" : undefined}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium text-muted-foreground shadow-xs outline-none transition-colors duration-150 hover:border-foreground/25 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60 motion-reduce:transition-none sm:min-h-8"
            >
              {exportAll?.busy ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />}
              {exportAll ? (exportAll.busy ? "Exporting…" : (exportAll.label ?? "Export CSV")) : server ? "Export page CSV" : "Export CSV"}
            </button>
          )}
          {hideable.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border/80 bg-background/80 px-3 text-xs font-medium text-muted-foreground shadow-xs outline-none transition-all duration-150 hover:border-foreground/30 hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:min-h-8">
                <Columns3 className="size-3.5" aria-hidden="true" />
                Columns
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                  {hideable.map((c) => (
                    <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)}>
                      {c.columnDef.header as string}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          </div>
        </div>
      )}
      {bulkActions && enableRowSelection && selectedRows.length > 0 && (
        <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-3 border-b border-primary-ink/20 bg-primary-ink/10 px-4 py-2 text-sm shadow-[inset_3px_0_0_var(--primary-ink)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-200">
          <p className="inline-flex items-center gap-2 font-semibold text-foreground" aria-live="polite">
            <span className="inline-flex min-w-6 items-center justify-center rounded-md bg-primary px-1.5 py-0.5 text-xs tabular-nums text-primary-foreground">{selectedRows.length}</span>
            selected
          </p>
          <div className="flex flex-wrap items-center gap-2">{bulkActions(selectedRows)}</div>
          <Button variant="ghost" size="sm" className="ml-auto min-h-11 gap-1 sm:min-h-8" onClick={() => table.resetRowSelection()}>
            <X className="size-3.5" aria-hidden="true" />
            Clear selection
          </Button>
        </div>
      )}
      {/* Focusable when scrollClassName constrains height so keyboard users can scroll vertically (WCAG 2.1.1); horizontal scrolling is handled by Table's inner container. */}
      <div
        tabIndex={scrollClassName ? 0 : undefined}
        role={scrollClassName || mobileCards ? "region" : undefined}
        aria-label={scrollClassName ? (ariaLabel ? `${ariaLabel} (scrollable)` : "Data table") : (mobileCards && ariaLabel ? `${ariaLabel} (table)` : undefined)}
        className={cn("outline-none transition-opacity duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none", scrollClassName && "overflow-y-auto", server?.busy && "opacity-60", mobileCards && "max-md:hidden", scrollClassName)}
      >
      <Table ref={tableRef} aria-label={ariaLabel} aria-busy={isLoading || undefined} className={cn(custom && "min-w-full [&_td]:overflow-hidden [&_td]:text-ellipsis")}>
        <colgroup>
          {table.getVisibleLeafColumns().map((c) => <col key={c.id} data-col={c.id} />)}
        </colgroup>
        <TableHeader>
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id} className="h-11 border-b bg-muted/60 hover:bg-muted/60">
              {headerGroup.headers.map((header) => {
                const sortDirection = header.column.getIsSorted();
                const numeric = header.column.columnDef.meta?.numeric;
                const ariaSort = !header.column.getCanSort()
                  ? undefined
                  : sortDirection === "asc" ? "ascending" : sortDirection === "desc" ? "descending" : "none";
                return (
                  <TableHead
                    key={header.id}
                    data-col={header.column.id}
                    aria-sort={ariaSort}
                    className={cn(canResize && "group/th", "sticky top-0 z-10 text-xs font-semibold tracking-wide backdrop-blur-sm", sortDirection ? "text-foreground" : "text-muted-foreground", toolbar ? "px-3" : "px-4", numeric && "text-right", header.column.columnDef.meta?.className, "bg-muted/95")}
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      // uppercase/tracking repeated here: Tailwind's preflight resets text-transform
                      // on <button>, so sortable headers otherwise render Title Case next to the
                      // UPPERCASE non-sortable ones.
                      <button
                        type="button"
                        className={cn(
                          "group/sort -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors motion-reduce:transition-none hover:bg-foreground/5 hover:text-foreground max-md:min-h-11 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                        )}
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sortDirection === "asc" && <ArrowUp className="size-3 text-primary-ink" aria-hidden="true" />}
                        {sortDirection === "desc" && <ArrowDown className="size-3 text-primary-ink" aria-hidden="true" />}
                        {!sortDirection && <ArrowUpDown className="size-3 opacity-40 transition-opacity motion-reduce:transition-none group-hover/sort:opacity-80" aria-hidden="true" />}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                    {canResize && !header.isPlaceholder && header.column.id !== SELECTION_COLUMN_ID && header.column.columnDef.enableResizing !== false && typeof header.column.columnDef.header === "string" && (
                      // Hairline grip on the column's right edge: drag, or focus and use Left/Right (Shift = bigger steps).
                      <span
                        role="separator"
                        tabIndex={0}
                        aria-orientation="vertical"
                        aria-label={`Resize ${header.column.columnDef.header} column`}
                        onPointerDown={(e) => startResize(e, header.column.id)}
                        onKeyDown={(e) => keyResize(e, header.column.id)}
                        className="absolute right-0 top-1/2 flex h-7 w-3 -translate-y-1/2 cursor-col-resize touch-none items-center justify-center outline-none max-md:hidden before:h-4 before:w-px before:bg-border before:transition-colors hover:before:w-0.5 hover:before:bg-primary-ink focus-visible:before:w-0.5 focus-visible:before:bg-primary-ink focus-visible:ring-2 focus-visible:ring-ring motion-reduce:before:transition-none"
                      />
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {error && !isLoading ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={tableColumns.length} className="h-auto p-0">
                <ListErrorPanel error={error.cause ?? error.message} noun="rows" onRetry={error.onRetry} className="m-3 border-0 shadow-none" />
              </TableCell>
            </TableRow>
          ) : isLoading ? (
            Array.from({ length: pageSize }).map((_, i) => (
              <TableRowSkeleton key={i} columns={tableColumns.length} />
            ))
          ) : rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={tableColumns.length} className="h-auto p-0">
                {isFiltered ? (
                  <EmptyState
                    variant="filtered"
                    icon={emptyState.icon}
                    title={filteredEmptyState?.title ?? "No results match your filters"}
                    description={filteredEmptyState?.description ?? "Try a different search or adjust your filters."}
                    action={onClearFilters ? { label: "Clear filters", onClick: onClearFilters } : undefined}
                  />
                ) : (
                  <EmptyState className="rounded-none border-0" {...emptyState} />
                )}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? "selected" : undefined}
                className="h-(--row-h)"
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      toolbar ? "px-3 py-(--cell-py)" : "px-4 py-3.5",
                      cell.column.columnDef.meta?.numeric && "text-right tabular-nums",
                      cell.column.columnDef.meta?.className
                    )}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      </div>
      {mobileCards && (
        <div className={cn("md:hidden transition-opacity duration-150 motion-reduce:transition-none", server?.busy && "opacity-60")} data-mobile-view aria-label={ariaLabel ? `${ariaLabel} (cards)` : undefined}>
          {error && !isLoading ? (
            <ListErrorPanel error={error.cause ?? error.message} noun="rows" onRetry={error.onRetry} className="m-3 border-0 shadow-none" />
          ) : isLoading ? (
            <MobileCardSkeleton count={Math.min(pageSize, 5)} />
          ) : rows.length === 0 ? (
            isFiltered ? (
              <EmptyState variant="filtered" icon={emptyState.icon} title={filteredEmptyState?.title ?? "No results match your filters"} description={filteredEmptyState?.description ?? "Try a different search or adjust your filters."} action={onClearFilters ? { label: "Clear filters", onClick: onClearFilters } : undefined} />
            ) : (
              <EmptyState className="rounded-none border-0" {...emptyState} />
            )
          ) : (
            <>
              <MobileSortBar table={table} ariaLabel={ariaLabel} />
              <MobileCards
                table={table}
                rows={rows}
                renderCard={renderMobileCard}
                selectionHeader={enableRowSelection ? (
                  <label className="flex min-h-11 items-center gap-3 border-b bg-muted/25 px-3 text-xs font-medium text-muted-foreground">
                    <Checkbox
                      checked={table.getIsAllPageRowsSelected()}
                      indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
                      onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
                      aria-label="Select all rows on this page"
                    />
                    Select all on this page
                  </label>
                ) : undefined}
              />
            </>
          )}
        </div>
      )}
      {server && !isLoading && rows.length > 0 && server.footer}
      {!server && (toolbar || richFooter) && !isLoading && rows.length > 0 && (table.getPageCount() > 1 || (totalCount ?? table.getPrePaginationRowModel().rows.length) > 10) && (
        <PaginationView
          page={table.getState().pagination.pageIndex + 1}
          pageSize={table.getState().pagination.pageSize}
          total={totalCount ?? table.getPrePaginationRowModel().rows.length}
          onPage={(p) => table.setPageIndex(p - 1)}
          onPageSize={(sz) => table.setPageSize(sz)}
        />
      )}
      {!server && !toolbar && !richFooter && !isLoading && rows.length > 0 && (table.getPageCount() > 1 || (totalCount ?? 0) > rows.length) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/25 px-4 py-2.5">
          <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
            {(() => {
              const total = totalCount ?? table.getPrePaginationRowModel().rows.length;
              const { pageIndex, pageSize: ps } = table.getState().pagination;
              return `${pageIndex * ps + 1}-${Math.min((pageIndex + 1) * ps, table.getPrePaginationRowModel().rows.length)} of ${total}`;
            })()}
          </p>
          <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 min-w-11 px-4"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 min-w-11 px-4"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
          >
            Next
          </Button>
          </div>
        </div>
      )}
    </div>
  );
}
