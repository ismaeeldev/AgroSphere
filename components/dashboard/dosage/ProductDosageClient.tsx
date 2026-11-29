"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SafeImg } from "@/components/dashboard/SafeImg";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "@/lib/toast";
import { FlaskConical, Package, Plus, RefreshCw } from "lucide-react";
import { DataTable } from "@/components/dashboard/DataTable";
import { EmptyState } from "@/components/shared/EmptyState";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { formatBaseDose, type DosageConfigDTO, type UnconfiguredProductDTO } from "@/lib/dosage/shared";
import { DosageConfigDialog, type DosageDialogTarget } from "./DosageConfigDialog";

type View = "configured" | "unconfigured";

function Thumb({ src }: { src: string | null; name?: string }) {
  const fallback = (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/50 shadow-2xs" aria-hidden="true">
      <Package className="h-4 w-4 text-muted-foreground" />
    </span>
  );
  return <SafeImg src={src} deliveryWidth={36} className="h-9 w-9 shrink-0 rounded-lg border border-border/70 object-cover shadow-2xs" fallback={fallback} />;
}

export function ProductDosageClient({ highlightId }: { highlightId?: string }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [configs, setConfigs] = useState<DosageConfigDTO[]>([]);
  const [unconfigured, setUnconfigured] = useState<UnconfiguredProductDTO[]>([]);
  const [view, setView] = useState<View>("configured");
  const viewChosen = useRef(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [target, setTarget] = useState<DosageDialogTarget>({ config: null, product: null });
  const [removing, setRemoving] = useState<DosageConfigDTO | null>(null);
  const highlightRef = useRef<HTMLLIElement | null>(null);
  const removingRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/dosage-calculator/products", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error("load_failed");
      const c: DosageConfigDTO[] = body.configs ?? [];
      const u: UnconfiguredProductDTO[] = body.unconfigured ?? [];
      setConfigs(c);
      setUnconfigured(u);
      setLoadError(false);
      if (!viewChosen.current) {
        viewChosen.current = true;
        // Deep link from Module 6.4 lands on the nudge list; a tenant with products but nothing
        // configured also lands there (the more useful view) instead of an empty table.
        const highlightUnconfigured = !!highlightId && u.some((p) => p.id === highlightId);
        setView(highlightUnconfigured || (c.length === 0 && u.length > 0) ? "unconfigured" : "configured");
      }
    } catch {
      setLoadError(true);
      toast.error("Could not load dosage config.");
    } finally {
      setLoading(false);
    }
  }, [highlightId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (!loading && view === "unconfigured") highlightRef.current?.scrollIntoView({ block: "center" });
  }, [loading, view]);

  function openAdd(product: UnconfiguredProductDTO | null) {
    setTarget({ config: null, product });
    setDialogOpen(true);
  }

  function openEdit(config: DosageConfigDTO) {
    setTarget({ config, product: null });
    setDialogOpen(true);
  }

  function handleSaved(saved: DosageConfigDTO) {
    setConfigs((prev) => [...prev.filter((c) => c.id !== saved.id), saved].sort((a, b) => a.productName.localeCompare(b.productName)));
    setUnconfigured((prev) => prev.filter((p) => p.id !== saved.productId));
  }

  async function confirmRemove() {
    if (!removing || removingRef.current) return;
    removingRef.current = true;
    const cfg = removing;
    try {
      const res = await fetch(`/api/dashboard/dosage-calculator/products/${cfg.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setConfigs((prev) => prev.filter((c) => c.id !== cfg.id));
      setUnconfigured((prev) =>
        [...prev, { id: cfg.productId, name: cfg.productName, image: cfg.productImage }].sort((a, b) => a.name.localeCompare(b.name))
      );
      toast.success("Dosage config removed.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not remove dosage config."));
    } finally {
      removingRef.current = false;
      setRemoving(null);
    }
  }

  const columns = useMemo<ColumnDef<DosageConfigDTO, unknown>[]>(
    () => [
      {
        id: "thumb",
        header: () => <span className="sr-only">Image</span>,
        enableSorting: false,
        cell: ({ row }) => <Thumb src={row.original.productImage} name={row.original.productName} />,
        meta: { className: "w-14" },
      },
      { accessorKey: "productName", header: "Product", cell: ({ row }) => <span className="text-sm font-semibold text-foreground">{row.original.productName}</span> },
      {
        id: "baseDose",
        header: "Base dose",
        accessorFn: (r) => r.baseDoseValue,
        cell: ({ row }) => (
          <span className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground shadow-2xs">
            {formatBaseDose(row.original.baseDoseValue, row.original.baseDoseUnit)}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: "Description",
        enableSorting: false,
        meta: { className: "hidden sm:table-cell" },
        cell: ({ row }) => (
          <span className="block max-w-[16rem] truncate text-sm text-muted-foreground" title={row.original.description}>
            {row.original.description || <span className="text-muted-foreground/60">—</span>}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        meta: { className: "w-44 text-right" },
        cell: ({ row }) => (
          <div className="flex justify-end gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openEdit(row.original)}
              aria-label={`Edit dosage for ${row.original.productName}`}
              className="rounded-lg text-xs font-semibold transition-colors duration-150 hover:bg-muted/60 max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setRemoving(row.original)}
              aria-label={`Remove dosage config for ${row.original.productName}`}
              className="rounded-lg text-xs font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/10 hover:text-destructive max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
            >
              Remove Config
            </Button>
          </div>
        ),
      },
    ],
    []
  );

  if (loadError && !loading) {
    return (
      <EmptyState
        icon={RefreshCw}
        title="Could not load dosage config"
        description="Check your connection and try again."
        action={{ label: "Retry", onClick: () => void load() }}
      />
    );
  }

  const noProductsAtAll = !loading && configs.length === 0 && unconfigured.length === 0;
  if (noProductsAtAll) {
    return (
      <EmptyState
        icon={Package}
        title="No products to configure"
        description="Add active products to your catalog first, then set their base dose here."
      />
    );
  }

  const highlightedConfigured = !!highlightId && configs.some((c) => c.productId === highlightId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Product dosage view" className="inline-flex flex-wrap rounded-xl border border-border/80 bg-muted/50 p-1 shadow-2xs backdrop-blur-xs">
          {(
            [
              { key: "configured", label: `Configured${loading ? "" : ` (${configs.length})`}` },
              { key: "unconfigured", label: `Products without dosage config${loading ? "" : ` (${unconfigured.length})`}` },
            ] as { key: View; label: string }[]
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={view === tab.key}
              onClick={() => setView(tab.key)}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all duration-150 max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none",
                view === tab.key ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Button onClick={() => openAdd(null)} className="rounded-xl shadow-xs transition-all duration-150 max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add Dosage Config
        </Button>
      </div>

      {highlightedConfigured && view === "configured" && (
        <p className="text-sm text-muted-foreground">
          That product already has dosage config. Use Edit on its row to change it.
        </p>
      )}

      {view === "configured" ? (
        <DataTable
          columns={columns}
          data={configs}
          isLoading={loading}
          getRowId={(r) => r.id}
          emptyState={{
            icon: FlaskConical,
            title: "No products configured",
            description: "Add a base dose for a product to offer it in the Precision Dose Calculator.",
          }}
        />
      ) : loading ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg border bg-card p-3">
              <ShimmeringSkeleton className="h-9 w-9" />
              <ShimmeringSkeleton className="h-4 w-40" />
            </div>
          ))}
        </div>
      ) : unconfigured.length === 0 ? (
        <EmptyState icon={FlaskConical} title="Every active product has dosage config" description="Nothing to configure right now." />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {unconfigured.map((p) => {
            const highlighted = p.id === highlightId;
            return (
              <li
                key={p.id}
                ref={highlighted ? highlightRef : undefined}
                data-highlighted={highlighted ? "true" : undefined}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-3.5 shadow-2xs transition-all duration-150 hover:border-border hover:bg-muted/20 hover:shadow-xs motion-reduce:transition-none",
                  highlighted && "ring-2 ring-ring"
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Thumb src={p.image} name={p.name} />
                  <span className="truncate text-sm font-semibold text-foreground">{p.name}</span>
                  <Badge className="rounded-full border border-warning/30 bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning-ink shadow-2xs">Not configured</Badge>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openAdd(p)}
                  aria-label={`Add Dosage Config for ${p.name}`}
                  className="rounded-lg border-border/80 text-xs font-semibold shadow-2xs transition-colors duration-150 hover:border-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
                >
                  Add Dosage Config
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        Only active products are offered. Manage the catalog in{" "}
        <Link href="/dashboard/products" className="font-medium text-primary underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring">
          Products
        </Link>
        .
      </p>

      <DosageConfigDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        target={target}
        unconfigured={unconfigured}
        mixCandidates={configs.map((c) => ({ id: c.productId, name: c.productName }))}
        onSaved={handleSaved}
        onConflict={() => void load()}
      />

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Remove dosage config?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              {removing?.productName} will no longer appear in the Precision Dose Calculator until you configure it again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="rounded-xl transition-colors duration-150 motion-reduce:transition-none" onClick={() => void confirmRemove()}>Remove config</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
