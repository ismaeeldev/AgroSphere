"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Sprout, MoreVertical, RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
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
import { EmptyState } from "@/components/shared/EmptyState";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { CATEGORY_ICON_MAP } from "@/components/dashboard/categories/category-icon-map";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { formatMultiplier, type CropDTO } from "@/lib/dosage/shared";
import { CropFormDialog } from "./CropFormDialog";

export function CropsClient() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [crops, setCrops] = useState<CropDTO[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CropDTO | null>(null);
  const [deleting, setDeleting] = useState<CropDTO | null>(null);
  const deletingRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/dosage-calculator/crops", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error("load_failed");
      setCrops(body.crops ?? []);
      setLoadError(false);
    } catch {
      setLoadError(true);
      toast.error("Could not load crops.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  function openCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  // Saved crop is merged into local state (sorted by name like the API) so the card appears
  // immediately with no re-fetch flicker.
  function handleSaved(saved: CropDTO) {
    setCrops((prev) => [...prev.filter((c) => c.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
  }

  async function confirmDelete() {
    if (!deleting || deletingRef.current) return;
    deletingRef.current = true;
    const target = deleting;
    try {
      const res = await fetch(`/api/dashboard/dosage-calculator/crops/${target.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setCrops((prev) => prev.filter((c) => c.id !== target.id));
      toast.success(`${target.name} removed.`);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not delete crop."));
    } finally {
      deletingRef.current = false;
      setDeleting(null);
    }
  }

  if (loadError && !loading) {
    return (
      <EmptyState
        icon={RefreshCw}
        title="Could not load crops"
        description="Check your connection and try again."
        action={{ label: "Retry", onClick: () => void load() }}
      />
    );
  }

  if (!loading && crops.length === 0) {
    return (
      <>
        <EmptyState
          icon={Sprout}
          title="No crops configured"
          description="Add crops to power your Precision Dose Calculator."
          action={{ label: "Add Crop", onClick: openCreate }}
        />
        <CropFormDialog open={formOpen} onOpenChange={setFormOpen} crop={editing} onSaved={handleSaved} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-foreground">Crops</h2>
        <Button onClick={openCreate} className="min-h-11 rounded-xl shadow-xs transition-all duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add Crop
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {loading
          ? [0, 1, 2, 3].map((i) => (
              <Card key={i} className="gap-3 rounded-2xl border border-border/80 p-5 shadow-xs">
                <ShimmeringSkeleton className="h-10 w-10 rounded-xl" />
                <ShimmeringSkeleton className="h-4 w-24" />
                <ShimmeringSkeleton className="h-8 w-16" />
              </Card>
            ))
          : crops.map((crop) => {
              // A seeded or legacy icon key that is not in the picker set falls back to Sprout, not the "?" glyph.
              const Icon = CATEGORY_ICON_MAP[crop.icon] ?? Sprout;
              return (
                <Card key={crop.id} data-testid="crop-card" className="group relative flex flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-border hover:shadow-md motion-reduce:transition-none motion-reduce:hover:transform-none">
                  <div className="absolute top-3 right-3">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="size-11 rounded-lg p-0 text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground sm:size-8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
                          />
                        }
                      >
                        <MoreVertical className="h-4 w-4" />
                        <span className="sr-only">Actions for {crop.name}</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
                        <DropdownMenuItem
                          onClick={() => {
                            setEditing(crop);
                            setFormOpen(true);
                          }}
                        >
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => setDeleting(crop)}>Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <div className="flex size-10 items-center justify-center rounded-xl border border-border/70 bg-muted/40 shadow-2xs transition-colors duration-150 group-hover:border-primary/30 group-hover:bg-primary/10 motion-reduce:transition-none">
                      <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                    </div>
                    <p className="truncate pr-8 text-sm font-semibold text-foreground" title={crop.name}>{crop.name}</p>
                  </div>
                  <div className="border-t border-border/50 pt-2.5">
                    <p className="font-mono text-2xl font-bold tracking-tight tabular-nums text-foreground">{formatMultiplier(crop.multiplier)}</p>
                    <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Dose multiplier</p>
                  </div>
                </Card>
              );
            })}
      </div>

      <CropFormDialog open={formOpen} onOpenChange={setFormOpen} crop={editing} onSaved={handleSaved} />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              This crop will no longer be offered in the Precision Dose Calculator.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="rounded-xl transition-colors duration-150 motion-reduce:transition-none" onClick={() => void confirmDelete()}>Delete crop</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
