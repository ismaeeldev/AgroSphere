"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator, Eye, MapPin, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import { doseLink, formatPerimeter, type FieldDTO } from "@/lib/field-mapping/shared";
import { FieldThumb } from "./FieldThumb";

// Module 10.4 - the ONE saved-fields list, shared by /field-mapping and Module 10.5's /profile. Self-fetching
// (TanStack Query -> GET /api/storefront/field-mapping, which is scoped to the session customer + tenant);
// it depends on nothing from the host page's layout or routing: "View" is a plain link to
// /field-mapping?view={id} and "Draw a Field" scrolls to #field-tool when present, else navigates there.

export const fieldsQueryKey = (customerId: string) => ["field-mapping", "fields", customerId] as const;

async function fetchFields(): Promise<FieldDTO[]> {
  const res = await fetch("/api/storefront/field-mapping", { cache: "no-store" });
  if (!res.ok) throw new Error("load_failed");
  return ((await res.json()) as { fields: FieldDTO[] }).fields;
}

export function SavedFieldsList({ customerId, onFieldDeleted }: { customerId: string; onFieldDeleted?: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [pending, setPending] = useState<FieldDTO | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: fieldsQueryKey(customerId), queryFn: fetchFields });

  const del = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/storefront/field-mapping/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error("delete_failed");
    },
    onSuccess: async () => {
      setPending(null);
      await qc.invalidateQueries({ queryKey: fieldsQueryKey(customerId) });
      toast.success("Field deleted");
      onFieldDeleted?.();
    },
    onError: (_e, id) => toast.error("Could not delete the field.", { action: { label: "Retry", onClick: () => del.mutate(id) } }),
  });

  const drawField = () => {
    const el = document.getElementById("field-tool");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.focus({ preventScroll: true });
    } else router.push("/field-mapping");
  };

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading saved fields">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="h-full gap-3 p-4">
            <ShimmeringSkeleton className="h-32 w-full rounded-lg" />
            <div className="min-w-0 space-y-1"><ShimmeringSkeleton className="h-6 w-2/3" /><ShimmeringSkeleton className="h-5 w-1/2" /></div>
            <div className="mt-auto flex flex-wrap gap-2"><ShimmeringSkeleton className="h-11 w-20 sm:h-7" /><ShimmeringSkeleton className="order-last h-11 w-full sm:order-none sm:h-7 sm:w-56" /></div>
          </Card>
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <Card className="items-center gap-3 px-6 py-8 text-center">
        <p className="text-sm text-muted-foreground">Could not load your saved fields.</p>
        <Button variant="outline" onClick={() => void refetch()}>Try again</Button>
      </Card>
    );
  }
  if (!data || data.length === 0) {
    return (
      <EmptyState
        icon={MapPin}
        title="No saved fields yet"
        description="Draw your farm's boundary to track area, health, and dosage calculations"
        action={{ label: "Draw a Field", onClick: drawField }}
      />
    );
  }

  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.map((f) => (
          <li key={f.id}>
            <Card className="h-full gap-3 p-4">
              <FieldThumb boundary={f.boundary} className="h-32 w-full rounded-lg bg-muted" />
              <div className="min-w-0">
                <h3 className="truncate font-semibold text-foreground">{f.name}</h3>
                <p className="text-sm text-muted-foreground">
                  {f.areaAcres.toFixed(2)} acres · {formatPerimeter(f.perimeter)}
                </p>
              </div>
              <div className="mt-auto flex flex-wrap gap-2">
                <Link href={`/field-mapping?view=${encodeURIComponent(f.id)}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-11 focus-visible:ring-2 focus-visible:ring-ring sm:h-7")}>
                  <Eye className="mr-1 h-4 w-4" /> View
                </Link>
                <Link href={doseLink(f.areaAcres, f.id)} className={cn(buttonVariants({ size: "sm" }), "order-last h-11 w-full justify-center focus-visible:ring-2 focus-visible:ring-ring sm:order-none sm:h-7 sm:w-auto")}>
                  <Calculator className="mr-1 h-4 w-4" /> Calculate Dose for This Field
                </Link>
                <Button variant="ghost" size="sm" className="ml-auto h-11 w-11 focus-visible:ring-2 focus-visible:ring-ring sm:h-7 sm:w-auto" aria-label={`Delete ${f.name}`} onClick={() => setPending(f)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <AlertDialog open={pending !== null} onOpenChange={(o) => { if (!o && !del.isPending) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this saved field?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete this saved field? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-8" disabled={del.isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" className="h-11 sm:h-8" disabled={del.isPending} onClick={() => pending && del.mutate(pending.id)}>
              {del.isPending ? "Deleting..." : "Delete"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
