"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { RevealGroup, RevealItem, StatusPill, FOCUS_RING } from "@/components/dashboard/products/catalog-ui";
import { Button } from "@/components/ui/button";
import { RowMenu } from "@/components/shared/DataTableRowMenu";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import { FilterChips, type FilterChip } from "@/components/dashboard/lists/FilterChips";
import { SavedViews, type ViewPreset } from "@/components/dashboard/lists/SavedViews";
import { UrlSearchField } from "@/components/dashboard/lists/UrlSearchField";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { FolderPlus, Plus, SearchX } from "lucide-react";
import { toast } from "@/lib/toast";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { CategoryFormDialog, type CategoryRow } from "./CategoryFormDialog";
import { DeleteBlockedDialog } from "./DeleteBlockedDialog";
import { getCategoryIconComponent } from "./category-icon-map";

const STATUS_ITEMS = [
  { value: "all", label: "All categories" },
  { value: "used", label: "With products" },
  { value: "empty", label: "Empty" },
];
const SORT_ITEMS = [
  { value: "name:asc", label: "Name A to Z" },
  { value: "name:desc", label: "Name Z to A" },
  { value: "productCount:desc", label: "Most products" },
  { value: "productCount:asc", label: "Fewest products" },
];
const VIEW_PRESETS: ViewPreset[] = [
  { name: "Empty categories", query: "status=empty" },
  { name: "Most products", query: "sort=productCount&dir=desc" },
  { name: "In use", query: "status=used" },
];

export function CategoriesGridClient() {
  // Search, filter and sort live in the URL (?q=&status=used|empty&sort=name|productCount&dir=); the list is small, so they apply client-side.
  const list = useUrlList({ sorts: ["name", "productCount"], statuses: ["used", "empty"], defaultSort: "name", defaultDir: "asc" });
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CategoryRow | null>(null);
  const [deleteBlocked, setDeleteBlocked] = useState<{ productCount: number; archivedCount: number; categoryId: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/categories");
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error("load_failed");
      setCategories(body.categories ?? []);
      setLoadError(false);
    } catch {
      setLoadError(true);
      toast.error("Could not load categories.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
  }, []);

  function openCreate() {
    setEditingCategory(null);
    setFormOpen(true);
  }

  function openEdit(category: CategoryRow) {
    setEditingCategory(category);
    setFormOpen(true);
  }

  async function handleDelete(category: CategoryRow) {
    try {
      const res = await fetch(`/api/dashboard/categories/${category.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        if (apiError.error === "category_in_use" && apiError.meta) {
          const meta = apiError.meta as { productCount: number; archivedCount?: number; categoryId: string };
          setDeleteBlocked({ productCount: meta.productCount, archivedCount: meta.archivedCount ?? 0, categoryId: meta.categoryId });
          return;
        }
        throw apiError;
      }
      toast.success("Category deleted.");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not delete category."));
    }
  }

  if (!loading && loadError && categories.length === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader title="Categories" description="Group your products so farmers can browse them." />
        <ListErrorPanel noun="categories" onRetry={() => void load()} />
      </div>
    );
  }

  if (!loading && categories.length === 0) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader className="pb-0" title="Categories" description="Group your products so farmers can browse them." />
        <EmptyState
          icon={FolderPlus}
          title="No categories yet"
          description="Create your first category to start organizing products."
          action={{ label: "Add Category", onClick: openCreate }}
        />
        <CategoryFormDialog open={formOpen} onOpenChange={setFormOpen} category={editingCategory} onSaved={load} />
      </div>
    );
  }

  const total = categories.reduce((n, c) => n + c.productCount, 0);
  const statusFilter = list.status ?? "all";
  const sortKey = list.sort === "productCount" ? "productCount" : "name";
  const sortValue = `${sortKey}:${list.dir === "desc" ? "desc" : "asc"}`;
  const hasFilters = !!list.q || statusFilter !== "all";
  const needle = list.q.toLowerCase();
  const sign = list.dir === "desc" ? -1 : 1;
  const visible = categories
    .filter((c) => (!needle || c.name.toLowerCase().includes(needle) || (c.description ?? "").toLowerCase().includes(needle)) && (statusFilter === "all" || (statusFilter === "empty" ? c.productCount === 0 : c.productCount > 0)))
    .sort((a, b) => (sortKey === "name" ? a.name.localeCompare(b.name) : a.productCount - b.productCount || a.name.localeCompare(b.name)) * sign);
  const chips: FilterChip[] = [];
  if (list.q) chips.push({ key: "q", label: "Search", value: list.q });
  if (statusFilter !== "all") chips.push({ key: "status", label: "Show", value: STATUS_ITEMS.find((i) => i.value === statusFilter)?.label ?? statusFilter });
  return (
    <RevealGroup className="flex flex-col gap-4">
      <RevealItem>
        <PageHeader
          className="pb-0"
          title="Categories"
          description={loading ? "Loading categories…" : `${categories.length} categor${categories.length === 1 ? "y" : "ies"} organising ${total} product${total === 1 ? "" : "s"}.`}
          actions={
            <Button onClick={openCreate} className={`min-h-11 ${FOCUS_RING}`}>
              <Plus className="size-4" aria-hidden /> Add Category
            </Button>
          }
        />
      </RevealItem>

      <RevealItem>
        <FilterBar aria-label="Category filters">
          <FilterField label="Search" grow>
            <UrlSearchField list={list} label="Search categories by name or description" placeholder="Search categories…" />
          </FilterField>
          <FilterField half label="Show">
            <Select value={statusFilter} onValueChange={(v) => list.set({ status: v === "all" ? null : (v as string) })} items={STATUS_ITEMS}>
              <SelectTrigger aria-label="Category filter" className={FOCUS_RING}><SelectValue placeholder="Show" /></SelectTrigger>
              <SelectContent>{STATUS_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
            </Select>
          </FilterField>
          <FilterField half label="Sort">
            <Select value={sortValue} onValueChange={(v) => { const [k, d] = String(v).split(":"); const base = k === "name" && d === "asc"; list.set({ sort: base ? null : k, dir: base ? null : d }); }} items={SORT_ITEMS}>
              <SelectTrigger aria-label="Sort categories" className={FOCUS_RING}><SelectValue placeholder="Sort" /></SelectTrigger>
              <SelectContent>{SORT_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
            </Select>
          </FilterField>
          <SavedViews storageKey="categories" presets={VIEW_PRESETS} apply={list.apply} className="sm:min-h-9" />
          {hasFilters && <Button variant="ghost" size="sm" className={`sm:h-9 ${FOCUS_RING}`} onClick={() => list.clearFilters()}>Clear filters</Button>}
        </FilterBar>
        <FilterChips chips={chips} onRemove={(k) => list.set({ [k]: null })} onClearAll={() => list.clearFilters()} />
      </RevealItem>

      {!loading && visible.length === 0 ? (
        <EmptyState variant="filtered" icon={SearchX} title="No categories match" description="Try a different search or clear the filters." action={{ label: "Clear filters", onClick: () => list.clearFilters() }} />
      ) : null}

      <RevealItem className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {loading
          ? [0, 1, 2, 3].map((i) => <Card key={i} className="h-56 animate-pulse rounded-xl border-border/80" />)
          : visible.map((category) => {
              const Icon = getCategoryIconComponent(category.icon);
              return (
                <Card
                  key={category.id}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card p-0 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-md motion-reduce:hover:translate-y-0"
                >
                  <div className="absolute right-2.5 top-2.5 z-10">
                    <RowMenu
                      label={`Actions for ${category.name}`}
                      className="size-8 rounded-lg bg-background/80 shadow-xs backdrop-blur-md transition-colors hover:bg-background"
                      actions={[
                        { label: "Edit category", onSelect: () => openEdit(category) },
                        { label: "View products", href: `/dashboard/products?category=${category.id}` },
                        { label: "Delete", destructive: true, separatorBefore: true, onSelect: () => setConfirmDelete(category) },
                      ]}
                    />
                  </div>

                  <div className="relative h-28 w-full overflow-hidden bg-muted/40 sm:h-36">
                    {category.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin, out of this sub-module's next/image config scope
                      <img src={category.image} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-primary/5 to-primary/10">
                        <span className="flex size-14 items-center justify-center rounded-2xl bg-card/90 text-primary-ink shadow-sm ring-1 ring-border/80 backdrop-blur-xs transition-transform duration-300 group-hover:scale-110 motion-reduce:transition-none">
                          <Icon className="size-7" aria-hidden />
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-base font-semibold text-foreground tracking-tight" title={category.name}>{category.name}</p>
                        <StatusPill tone={category.productCount > 0 ? "info" : "neutral"} dot={false} className="shrink-0 text-xs font-medium">
                          {category.productCount} {category.productCount === 1 ? "product" : "products"}
                        </StatusPill>
                      </div>
                      {category.description ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{category.description}</p>
                      ) : (
                        <p className="text-xs italic text-muted-foreground/60">No description provided</p>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
      </RevealItem>

      <CategoryFormDialog open={formOpen} onOpenChange={setFormOpen} category={editingCategory} onSaved={load} />
      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {confirmDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>A category that still has products cannot be deleted. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="min-h-11" onClick={() => { const c = confirmDelete; setConfirmDelete(null); if (c) void handleDelete(c); }}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {deleteBlocked && (
        <DeleteBlockedDialog
          open={!!deleteBlocked}
          onOpenChange={(open) => !open && setDeleteBlocked(null)}
          productCount={deleteBlocked.productCount}
          archivedCount={deleteBlocked.archivedCount}
          categoryId={deleteBlocked.categoryId}
        />
      )}
    </RevealGroup>
  );
}
