"use client";

import { useId, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// F-414: after a return or refund of shipped/delivered goods, staff choose how many SEALED units go back on the shelf. Never automatic:
// opened agrochemicals must not be resold. The server enforces the limits again; this only picks sensible defaults and bounds.
interface Line {
  id: string;
  name: string;
  quantity: number;
  restockedQuantity?: number;
}

export function RestockReturnedPanel({ orderId, items, onDone }: { orderId: string; items: Line[]; onDone: () => void }) {
  const formId = useId();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const lines = items.map((i) => ({ ...i, remaining: i.quantity - (i.restockedQuantity ?? 0) })).filter((i) => i.remaining > 0);
  if (lines.length === 0) return null;

  async function submit() {
    const picked = lines
      .map((l) => ({ orderItemId: l.id, quantity: Number(qty[l.id] ?? "0") }))
      .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
    if (picked.length === 0) {
      toast.error("Enter how many sealed units to return to stock.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/dashboard/orders/${orderId}/restock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: picked }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(`${body?.units ?? picked.reduce((s, l) => s + l.quantity, 0)} unit(s) returned to stock.`);
      setQty({});
      onDone();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not return these items to stock."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`${formId}-h`} className="rounded-xl border border-border/80 bg-card p-4 text-card-foreground shadow-xs sm:p-5">
      <h2 id={`${formId}-h`} className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground">
        <PackageCheck className="size-4 text-primary-ink" aria-hidden="true" /> Return items to stock
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Only return sealed, resellable units. Opened or damaged agrochemicals must not go back on the shelf. This is never done automatically.
      </p>
      <div className="mt-3.5 flex flex-col gap-3">
        {lines.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
            <Label htmlFor={`${formId}-${l.id}`} className="min-w-0 flex-1 text-sm font-medium">
              {l.name} <span className="text-xs text-muted-foreground font-normal">(up to {l.remaining})</span>
            </Label>
            <Input
              id={`${formId}-${l.id}`}
              type="number"
              inputMode="numeric"
              min={0}
              max={l.remaining}
              step={1}
              value={qty[l.id] ?? ""}
              onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))}
              className="h-10 w-24 font-mono text-center rounded-lg"
              disabled={busy}
            />
          </div>
        ))}
      </div>
      <Button type="button" onClick={submit} disabled={busy} className="mt-4 min-h-11 md:min-h-10 rounded-lg shadow-xs">
        {busy ? <><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Returning…</> : "Return to stock"}
      </Button>
    </section>
  );
}
