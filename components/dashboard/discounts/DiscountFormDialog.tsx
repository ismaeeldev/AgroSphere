"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  currencySymbol,
  parseDiscountInput,
  type DiscountInputField,
  type DiscountScopeValue,
  type DiscountTypeValue,
} from "@/lib/discounts/shared";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
// <input type="date"> has FOUR Tab stops in Chromium: the month/day/year segments AND the
// calendar-picker button. On that last stop the input matches neither :focus nor :focus-visible
// (focus is inside its UA shadow root) — only :focus-within — so the ring keys off :focus-within,
// which covers all four stops (verified in the 6.6 final audit; :focus alone left the picker
// button with just Chrome's thin black UA outline).
const DATE_FOCUS_RING = "focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2";

export interface DiscountRow {
  id: string;
  code: string;
  type: DiscountTypeValue;
  value: number;
  usageLimitGlobal: number | null;
  usageLimitPerCustomer: number | null;
  minimumOrderValue: number | null;
  scope: DiscountScopeValue;
  scopeIds: string[];
  startDate: string | null;
  expiryDate: string | null;
  isActive: boolean;
  redemptionsUsed: number;
  status: "active" | "scheduled" | "expired" | "exhausted" | "deactivated";
  createdAt: string;
}

export interface ScopeOptions {
  categories: { id: string; name: string }[];
  products: { id: string; name: string; categoryId: string }[];
}

interface DiscountFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  discount: DiscountRow | null; // null = create mode
  scopeOptions: ScopeOptions;
  currency: string;
  onSaved: () => void;
}

// ISO <-> <input type="date"> (local calendar day). A start date means "from the start of that
// day"; an expiry date means "through the end of that day" — the helper text says so.
function isoToDateInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function dateInputToIso(value: string, endOfDay: boolean): string | null {
  if (!value) return null;
  const d = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// ---- Scope multi-select Combobox --------------------------------------------------------------
function ScopeMultiSelect({
  options,
  selected,
  onChange,
  noun,
  invalid,
}: {
  options: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
  noun: "product" | "category";
  invalid: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o.name])), [options]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const plural = noun === "product" ? "products" : "categories";

  function toggle(id: string) {
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  }

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-invalid={invalid || undefined}
              className={cn(
                "flex h-9 max-md:min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-2.5 text-left text-sm",
                invalid && "border-destructive",
                FOCUS_RING
              )}
            />
          }
        >
          <span className={cn("truncate", selected.length === 0 && "text-muted-foreground")}>
            {selected.length === 0 ? `Select ${plural}…` : `${selected.length} ${selected.length === 1 ? noun : plural} selected`}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent className="w-(--anchor-width) min-w-64 p-0">
          <div className="border-b p-2">
            <Input
              autoFocus
              placeholder={`Search ${plural}…`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={`Search ${plural}`}
              className={FOCUS_RING}
            />
          </div>
          <ul id={listId} role="listbox" aria-multiselectable="true" className="max-h-60 overflow-auto p-1">
            {options.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">No {plural} yet — add some first.</li>
            )}
            {options.length > 0 && filtered.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">No {plural} match “{query.trim()}”</li>
            )}
            {filtered.map((o) => {
              const isSelected = selected.includes(o.id);
              return (
                <li key={o.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onClick={() => toggle(o.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
                      FOCUS_RING
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border",
                        isSelected ? "border-primary bg-primary text-primary-foreground" : "border-input"
                      )}
                      aria-hidden="true"
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                    <span className="truncate">{o.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
      {selected.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`Selected ${plural}`}>
          {selected.map((id) => (
            <li key={id} className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs">
              <span className="truncate">{byId.get(id) ?? "Unavailable item"}</span>
              <button
                type="button"
                onClick={() => toggle(id)}
                aria-label={`Remove ${byId.get(id) ?? "item"}`}
                className={cn("rounded-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- The Dialog -------------------------------------------------------------------------------
// Module 6.6 — fields in the exact SRS 3.5.4 table order. `type` is a segmented control that
// switches the `value` suffix live (% vs the tenant's currency symbol); `code` is uppercased IN
// THE INPUT ITSELF as the tenant types, so they see exactly what farmers will type.
export function DiscountFormDialog({ open, onOpenChange, discount, scopeOptions, currency, onSaved }: DiscountFormDialogProps) {
  const isEdit = !!discount;
  const [code, setCode] = useState("");
  const [type, setType] = useState<DiscountTypeValue>("percentage");
  const [value, setValue] = useState("");
  const [usageLimitGlobal, setUsageLimitGlobal] = useState("");
  const [usageLimitPerCustomer, setUsageLimitPerCustomer] = useState("1");
  const [minimumOrderValue, setMinimumOrderValue] = useState("");
  const [scope, setScope] = useState<DiscountScopeValue>("store_wide");
  const [productIds, setProductIds] = useState<string[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [startDate, setStartDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [fieldError, setFieldError] = useState<{ field: DiscountInputField; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // Deferred (setTimeout 0), same react-hooks/set-state-in-effect fix as CategoryFormDialog.
    const t = setTimeout(() => {
      setCode(discount?.code ?? "");
      setType(discount?.type ?? "percentage");
      setValue(discount ? String(discount.value) : "");
      setUsageLimitGlobal(discount?.usageLimitGlobal != null ? String(discount.usageLimitGlobal) : "");
      setUsageLimitPerCustomer(discount ? (discount.usageLimitPerCustomer != null ? String(discount.usageLimitPerCustomer) : "") : "1");
      setMinimumOrderValue(discount?.minimumOrderValue != null ? String(discount.minimumOrderValue) : "");
      setScope(discount?.scope ?? "store_wide");
      setProductIds(discount?.scope === "products" ? discount.scopeIds : []);
      setCategoryIds(discount?.scope === "categories" ? discount.scopeIds : []);
      setStartDate(isoToDateInput(discount?.startDate ?? null));
      setExpiryDate(isoToDateInput(discount?.expiryDate ?? null));
      setIsActive(discount?.isActive ?? true);
      setFieldError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [open, discount]);

  const symbol = currencySymbol(currency);
  const scopeIds = scope === "products" ? productIds : scope === "categories" ? categoryIds : [];

  function buildPayload() {
    return {
      code,
      type,
      value: value.trim() === "" ? null : Number(value),
      usageLimitGlobal: usageLimitGlobal.trim() === "" ? null : Number(usageLimitGlobal),
      usageLimitPerCustomer: usageLimitPerCustomer.trim() === "" ? null : Number(usageLimitPerCustomer),
      minimumOrderValue: minimumOrderValue.trim() === "" ? null : Number(minimumOrderValue),
      scope,
      scopeIds,
      startDate: dateInputToIso(startDate, false),
      expiryDate: dateInputToIso(expiryDate, true),
      isActive,
    };
  }

  function errorFor(field: DiscountInputField) {
    return fieldError?.field === field ? fieldError.message : null;
  }

  function clearErrorFor(field: DiscountInputField) {
    if (fieldError?.field === field) setFieldError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const payload = buildPayload();
    // Same validator the server runs — instant inline feedback; the server re-validates regardless.
    const local = parseDiscountInput(payload);
    if (!local.ok) {
      setFieldError({ field: local.field, message: local.message });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(isEdit ? `/api/dashboard/discounts/${discount!.id}` : "/api/dashboard/discounts", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        const field = typeof body?.field === "string" ? (body.field as DiscountInputField) : null;
        if (field && (apiError.error === "validation_error" || apiError.error === "duplicate_discount_code")) {
          setFieldError({ field, message: apiError.message });
          return;
        }
        throw apiError;
      }
      toast.success(isEdit ? `Discount ${payload.code} updated.` : `Discount ${payload.code} created.`);
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't save the discount — check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  }

  const fieldClass = (field: DiscountInputField) => cn(FOCUS_RING, errorFor(field) && "border-destructive");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Edit ${discount!.code}` : "New discount code"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Used ${discount!.redemptionsUsed} ${discount!.redemptionsUsed === 1 ? "time" : "times"} so far. Changes apply to future checkouts only.`
              : "Farmers enter this code at checkout."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {/* code */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="discount-code">Code</Label>
            <Input
              id="discount-code"
              ref={codeRef}
              value={code}
              onChange={(e) => {
                // Uppercase the DOM value directly and restore the caret, so the input itself
                // shows HARVEST10 as "harvest10" is typed, without the cursor jumping to the end.
                const el = e.target;
                const pos = el.selectionStart;
                el.value = el.value.toUpperCase();
                if (pos !== null) el.setSelectionRange(pos, pos);
                setCode(el.value);
                clearErrorFor("code");
              }}
              placeholder="HARVEST10"
              maxLength={40}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!errorFor("code") || undefined}
              aria-describedby="discount-code-help"
              className={cn("font-mono uppercase tracking-wide", fieldClass("code"))}
            />
            {errorFor("code") ? (
              <p id="discount-code-help" className="text-sm text-destructive">{errorFor("code")}</p>
            ) : (
              <p id="discount-code-help" className="text-xs text-muted-foreground">Not case-sensitive for farmers — saved in capitals.</p>
            )}
          </div>

          {/* type + value — the type column is a little wider so "Fixed amount" never wraps */}
          <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-1.5">
              <span id="discount-type-label" className="text-sm font-medium">Type</span>
              <div role="radiogroup" aria-labelledby="discount-type-label" className="inline-flex w-full rounded-lg bg-muted p-1">
                {(
                  [
                    ["percentage", "Percentage"],
                    ["fixed", "Fixed amount"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={type === key}
                    onClick={() => {
                      setType(key);
                      clearErrorFor("value");
                    }}
                    className={cn(
                      "flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      FOCUS_RING,
                      type === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-value">Value</Label>
              <div className="relative">
                {type === "fixed" && (
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">
                    {symbol}
                  </span>
                )}
                <Input
                  id="discount-value"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  max={type === "percentage" ? 100 : undefined}
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    clearErrorFor("value");
                  }}
                  placeholder={type === "percentage" ? "10" : "5.00"}
                  aria-invalid={!!errorFor("value") || undefined}
                  aria-describedby={errorFor("value") ? "discount-value-error" : undefined}
                  className={cn(type === "fixed" ? "pl-7" : "pr-8", fieldClass("value"))}
                />
                {type === "percentage" && (
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">
                    %
                  </span>
                )}
              </div>
              {errorFor("value") && <p id="discount-value-error" className="text-sm text-destructive">{errorFor("value")}</p>}
            </div>
          </div>

          {/* usage limits */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-limit-global">Total uses</Label>
              <Input
                id="discount-limit-global"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={usageLimitGlobal}
                onChange={(e) => {
                  setUsageLimitGlobal(e.target.value);
                  clearErrorFor("usageLimitGlobal");
                }}
                placeholder="Unlimited"
                aria-invalid={!!errorFor("usageLimitGlobal") || undefined}
                className={fieldClass("usageLimitGlobal")}
              />
              {errorFor("usageLimitGlobal") ? (
                <p className="text-sm text-destructive">{errorFor("usageLimitGlobal")}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Turns off automatically once reached.</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-limit-customer">Uses per customer</Label>
              <Input
                id="discount-limit-customer"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={usageLimitPerCustomer}
                onChange={(e) => {
                  setUsageLimitPerCustomer(e.target.value);
                  clearErrorFor("usageLimitPerCustomer");
                }}
                placeholder="Unlimited"
                aria-invalid={!!errorFor("usageLimitPerCustomer") || undefined}
                className={fieldClass("usageLimitPerCustomer")}
              />
              {errorFor("usageLimitPerCustomer") ? (
                <p className="text-sm text-destructive">{errorFor("usageLimitPerCustomer")}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Refunded orders still count.</p>
              )}
            </div>
          </div>

          {/* minimum order value */}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="discount-minimum">Minimum order value</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground" aria-hidden="true">
                {symbol}
              </span>
              <Input
                id="discount-minimum"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={minimumOrderValue}
                onChange={(e) => {
                  setMinimumOrderValue(e.target.value);
                  clearErrorFor("minimumOrderValue");
                }}
                placeholder="No minimum"
                aria-invalid={!!errorFor("minimumOrderValue") || undefined}
                className={cn("pl-7", fieldClass("minimumOrderValue"))}
              />
            </div>
            {errorFor("minimumOrderValue") && <p className="text-sm text-destructive">{errorFor("minimumOrderValue")}</p>}
          </div>

          {/* scope */}
          <div className="flex flex-col gap-1.5">
            <span id="discount-scope-label" className="text-sm font-medium">Applies to</span>
            <div role="radiogroup" aria-labelledby="discount-scope-label" className="inline-flex w-full rounded-lg bg-muted p-1">
              {(
                [
                  ["store_wide", "Whole store"],
                  ["products", "Products"],
                  ["categories", "Categories"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={scope === key}
                  onClick={() => {
                    setScope(key);
                    clearErrorFor("scopeIds");
                  }}
                  className={cn(
                    "flex-1 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
                    FOCUS_RING,
                    scope === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {scope === "products" && (
              <ScopeMultiSelect
                options={scopeOptions.products}
                selected={productIds}
                onChange={(ids) => {
                  setProductIds(ids);
                  clearErrorFor("scopeIds");
                }}
                noun="product"
                invalid={!!errorFor("scopeIds")}
              />
            )}
            {scope === "categories" && (
              <ScopeMultiSelect
                options={scopeOptions.categories}
                selected={categoryIds}
                onChange={(ids) => {
                  setCategoryIds(ids);
                  clearErrorFor("scopeIds");
                }}
                noun="category"
                invalid={!!errorFor("scopeIds")}
              />
            )}
            {errorFor("scopeIds") && <p className="text-sm text-destructive">{errorFor("scopeIds")}</p>}
          </div>

          {/* dates */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-start">Start date</Label>
              <Input
                id="discount-start"
                type="date"
                value={startDate}
                max={expiryDate || undefined}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  clearErrorFor("startDate");
                  clearErrorFor("expiryDate");
                }}
                aria-invalid={!!errorFor("startDate") || undefined}
                className={cn(fieldClass("startDate"), DATE_FOCUS_RING)}
              />
              {errorFor("startDate") ? (
                <p className="text-sm text-destructive">{errorFor("startDate")}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Blank = usable immediately.</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="discount-expiry">Expiry date</Label>
              <Input
                id="discount-expiry"
                type="date"
                value={expiryDate}
                min={startDate || undefined}
                onChange={(e) => {
                  setExpiryDate(e.target.value);
                  clearErrorFor("expiryDate");
                }}
                aria-invalid={!!errorFor("expiryDate") || undefined}
                className={cn(fieldClass("expiryDate"), DATE_FOCUS_RING)}
              />
              {errorFor("expiryDate") ? (
                <p className="text-sm text-destructive">{errorFor("expiryDate")}</p>
              ) : (
                <p className="text-xs text-muted-foreground">Works through the end of this day.</p>
              )}
            </div>
          </div>

          {/* isActive */}
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox checked={isActive} onCheckedChange={(v) => setIsActive(!!v)} className={cn("mt-0.5", FOCUS_RING)} />
            <span>
              <span className="font-medium">Active</span>
              <span className="block text-xs text-muted-foreground">Turn off to stop this code working right away, e.g. if it leaked.</span>
            </span>
          </label>

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting} className={FOCUS_RING}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : isEdit ? (
                "Save changes"
              ) : (
                "Create discount"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
