"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/EmptyState";
import { FolderPlus, MoreVertical } from "lucide-react";
import { toast } from "sonner";
import { parseApiError } from "@/lib/api-error";
import { CategoryFormDialog, type CategoryRow } from "./CategoryFormDialog";
import { DeleteBlockedDialog } from "./DeleteBlockedDialog";
import { getCategoryIconComponent } from "./category-icon-map";

export function CategoriesGridClient() {
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryRow | null>(null);
  const [deleteBlocked, setDeleteBlocked] = useState<{ productCount: number; categoryId: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/categories");
      const body = await res.json();
      setCategories(body.categories ?? []);
    } catch {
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
          const meta = apiError.meta as { productCount: number; categoryId: string };
          setDeleteBlocked({ productCount: meta.productCount, categoryId: meta.categoryId });
          return;
        }
        throw apiError;
      }
      toast.success("Category deleted.");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete category.");
    }
  }

  if (!loading && categories.length === 0) {
    return (
      <>
        <EmptyState
          icon={FolderPlus}
          title="No categories yet"
          description="Create your first category to start organizing products."
          action={{ label: "Add Category", onClick: openCreate }}
        />
        <CategoryFormDialog open={formOpen} onOpenChange={setFormOpen} category={editingCategory} onSaved={load} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Categories</h1>
        <Button onClick={openCreate} className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Add Category
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading
          ? [0, 1, 2].map((i) => <Card key={i} className="h-48 animate-pulse" />)
          : categories.map((category) => {
              const Icon = getCategoryIconComponent(category.icon);
              return (
                <Card key={category.id} className="relative px-0 pt-0">
                  <div className="absolute top-2 right-2 z-10">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 bg-background/80 hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          />
                        }
                      >
                        <MoreVertical className="h-4 w-4" />
                        <span className="sr-only">Category actions</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onClick={() => openEdit(category)}>Edit</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDelete(category)}>Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {category.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary origin, out of this sub-module's next/image config scope
                    <img src={category.image} alt={category.name} className="h-32 w-full object-cover" />
                  ) : (
                    <div className="flex h-32 w-full items-center justify-center bg-secondary/10">
                      <Icon className="h-10 w-10 text-secondary" />
                    </div>
                  )}

                  <div className="flex flex-col gap-2 px-4 pb-4 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium">{category.name}</p>
                      <Badge className="bg-muted text-muted-foreground shrink-0">
                        {category.productCount} product{category.productCount === 1 ? "" : "s"}
                      </Badge>
                    </div>
                    {category.description && (
                      <p className="text-sm text-muted-foreground line-clamp-2">{category.description}</p>
                    )}
                  </div>
                </Card>
              );
            })}
      </div>

      <CategoryFormDialog open={formOpen} onOpenChange={setFormOpen} category={editingCategory} onSaved={load} />
      {deleteBlocked && (
        <DeleteBlockedDialog
          open={!!deleteBlocked}
          onOpenChange={(open) => !open && setDeleteBlocked(null)}
          productCount={deleteBlocked.productCount}
          categoryId={deleteBlocked.categoryId}
        />
      )}
    </div>
  );
}
