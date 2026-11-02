"use client";

import { useCallback, useEffect, useState } from "react";
import { Sprout, MoreVertical, RefreshCw } from "lucide-react";
import { toast } from "sonner";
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
import { getCategoryIconComponent } from "@/components/dashboard/categories/category-icon-map";
import { parseApiError } from "@/lib/api-error";
import { formatMultiplier, type CropDTO } from "@/lib/dosage/shared";
import { CropFormDialog } from "./CropFormDialog";

export function CropsClient() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [crops, setCrops] = useState<CropDTO[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CropDTO | null>(null);
  const [deleting, setDeleting] = useState<CropDTO | null>(null);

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
    if (!deleting) return;
    const target = deleting;
    try {
      const res = await fetch(`/api/dashboard/dosage-calculator/crops/${target.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setCrops((prev) => prev.filter((c) => c.id !== target.id));
      toast.success(`${target.name} removed.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete crop.");
    } finally {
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
        <h2 className="text-base font-semibold">Crops</h2>
        <Button onClick={openCreate} className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Add Crop
        </Button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {loading
          ? [0, 1, 2, 3].map((i) => (
              <Card key={i} className="gap-3 p-4">
                <ShimmeringSkeleton className="h-8 w-8" />
                <ShimmeringSkeleton className="h-4 w-24" />
                <ShimmeringSkeleton className="h-8 w-16" />
              </Card>
            ))
          : crops.map((crop) => {
              const Icon = getCategoryIconComponent(crop.icon);
              return (
                <Card key={crop.id} data-testid="crop-card" className="relative gap-2 p-4">
                  <div className="absolute top-2 right-2">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          />
                        }
                      >
                        <MoreVertical className="h-4 w-4" />
                        <span className="sr-only">Actions for {crop.name}</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem
                          onClick={() => {
                            setEditing(crop);
                            setFormOpen(true);
                          }}
                        >
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setDeleting(crop)}>Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <Icon className="h-6 w-6 text-secondary" aria-hidden="true" />
                  <p className="truncate pr-8 font-medium">{crop.name}</p>
                  <p className="text-2xl font-bold">{formatMultiplier(crop.multiplier)}</p>
                </Card>
              );
            })}
      </div>

      <CropFormDialog open={formOpen} onOpenChange={setFormOpen} crop={editing} onSaved={handleSaved} />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This crop will no longer be offered in the Precision Dose Calculator.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Delete crop</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
