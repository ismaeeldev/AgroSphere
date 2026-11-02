"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { parseApiError } from "@/lib/api-error";
import {
  DOSAGE_UNITS,
  DOSAGE_UNIT_LABELS,
  MAX_DESCRIPTION,
  parseBaseDoseValue,
  type DosageConfigDTO,
  type DosageUnitValue,
  type UnconfiguredProductDTO,
} from "@/lib/dosage/shared";

const UNIT_ITEMS = DOSAGE_UNITS.map((u) => ({ value: u, label: DOSAGE_UNIT_LABELS[u] }));

export interface DosageDialogTarget {
  /** Existing config being edited (product locked), or null when creating. */
  config: DosageConfigDTO | null;
  /** Product pre-selected and locked when opened from a specific product's context. */
  product: UnconfiguredProductDTO | null;
}

interface DosageConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: DosageDialogTarget;
  unconfigured: UnconfiguredProductDTO[];
  onSaved: (config: DosageConfigDTO) => void;
  /** Called after a 409 already_configured so the page can refresh its lists. */
  onConflict: () => void;
}

export function DosageConfigDialog({ open, onOpenChange, target, unconfigured, onSaved, onConflict }: DosageConfigDialogProps) {
  const isEdit = !!target.config;
  const lockedProduct = target.config
    ? { id: target.config.productId, name: target.config.productName }
    : target.product
      ? { id: target.product.id, name: target.product.name }
      : null;

  const [productId, setProductId] = useState<string | null>(null);
  const [doseValue, setDoseValue] = useState("");
  const [unit, setUnit] = useState<DosageUnitValue>("liters");
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setProductId(target.config?.productId ?? target.product?.id ?? null);
      setDoseValue(target.config ? String(target.config.baseDoseValue) : "");
      setUnit(target.config?.baseDoseUnit ?? "liters");
      setDescription(target.config?.description ?? "");
      setTouched(false);
      setFormError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [open, target]);

  const doseCheck = parseBaseDoseValue(doseValue);
  const doseError = touched && !doseCheck.ok ? doseCheck.message : null;
  const productError = touched && !productId ? "Choose a product." : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    setFormError(null);
    if (!productId || !doseCheck.ok) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        isEdit ? `/api/dashboard/dosage-calculator/products/${target.config!.id}` : "/api/dashboard/dosage-calculator/products",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(isEdit ? {} : { productId }),
            baseDoseValue: doseCheck.value,
            baseDoseUnit: unit,
            description: description.trim(),
          }),
        }
      );
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        if (apiError.error === "already_configured") {
          setFormError(apiError.message);
          onConflict();
          return;
        }
        throw apiError;
      }
      toast.success(isEdit ? "Dosage config updated." : "Dosage config added.");
      onOpenChange(false);
      onSaved(body.config as DosageConfigDTO);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save dosage config.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit dosage config" : "Add dosage config"}</DialogTitle>
          <DialogDescription>
            The base dose is the amount per acre the Precision Dose Calculator starts from.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dosage-product">Product</Label>
            {lockedProduct ? (
              <Input id="dosage-product" value={lockedProduct.name} readOnly disabled />
            ) : (
              <ProductPicker id="dosage-product" options={unconfigured} value={productId} onChange={setProductId} invalid={!!productError} />
            )}
            {productError && <p className="text-sm text-destructive">{productError}</p>}
          </div>

          <div className="grid grid-cols-[1fr_9rem] gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dosage-value">Base dose</Label>
              <Input
                id="dosage-value"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={doseValue}
                onChange={(e) => setDoseValue(e.target.value)}
                aria-invalid={doseError ? true : undefined}
                aria-describedby={doseError ? "dosage-value-error" : undefined}
                placeholder="2.5"
                className={cn(
                  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  doseError && "border-destructive"
                )}
              />
              {doseError && <p id="dosage-value-error" role="alert" className="text-sm text-destructive">{doseError}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="dosage-unit">Unit</Label>
              <Select value={unit} onValueChange={(v) => setUnit(v as DosageUnitValue)} items={UNIT_ITEMS}>
                <SelectTrigger id="dosage-unit" className="w-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIT_ITEMS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>
                      {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dosage-description">Description</Label>
            <Textarea
              id="dosage-description"
              value={description}
              maxLength={MAX_DESCRIPTION}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional, e.g. Standard dose for wheat and maize."
              className="focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
          </div>

          {formError && (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </p>
          )}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Add config"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Searchable picker over the products that do NOT have dosage config yet (client-side filter: the
// list is already loaded by the page). Hand-built ARIA combobox, same pattern as Module 9.2's.
function ProductPicker({
  id,
  options,
  value,
  onChange,
  invalid,
}: {
  id: string;
  options: UnconfiguredProductDTO[];
  value: string | null;
  onChange: (id: string) => void;
  invalid: boolean;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.id === value) ?? null;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  function pick(o: UnconfiguredProductDTO) {
    onChange(o.id);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={wrapRef} className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid ? true : undefined}
        autoComplete="off"
        placeholder={selected ? selected.name : "Search products without dosage config"}
        value={open ? query : (selected?.name ?? "")}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, Math.max(filtered.length - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && filtered[active]) {
            e.preventDefault();
            pick(filtered[active]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className={cn("pr-8 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", invalid && "border-destructive")}
      />
      <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      {open && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {filtered.length === 0 && (
            <li role="presentation" className="px-2 py-2 text-sm text-muted-foreground">
              {options.length === 0 ? "Every active product already has dosage config." : "No matching products."}
            </li>
          )}
          {filtered.map((o, i) => (
            <li
              key={o.id}
              role="option"
              aria-selected={value === o.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm", i === active && "bg-muted")}
            >
              <span className="truncate">{o.name}</span>
              {value === o.id && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
