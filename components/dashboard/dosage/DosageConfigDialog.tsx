"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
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
import { Field, FieldError, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { Combobox } from "@/components/dashboard/ui/Combobox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  DOSAGE_UNITS,
  DOSAGE_UNIT_LABELS,
  DOSAGE_UNIT_SYMBOLS,
  MAX_DESCRIPTION,
  MAX_PPE_NOTES,
  parseBaseDoseValue,
  parseGuidanceInput,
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
  /** Products that already have a dosage config (candidates for the tank-mix exclusion list). */
  mixCandidates?: { id: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: DosageDialogTarget;
  unconfigured: UnconfiguredProductDTO[];
  onSaved: (config: DosageConfigDTO) => void;
  /** Called after a 409 already_configured so the page can refresh its lists. */
  onConflict: () => void;
}

export function DosageConfigDialog({ open, onOpenChange, target, unconfigured, onSaved, onConflict, mixCandidates = [] }: DosageConfigDialogProps) {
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
  const [guide, setGuide] = useState<GuideState>(EMPTY_GUIDE_STATE);
  const [touched, setTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const { formRef, requestFocus } = useFocusFirstInvalid();
  const productOptions = useMemo(() => unconfigured.map((p) => ({ value: p.id, label: p.name })), [unconfigured]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setProductId(target.config?.productId ?? target.product?.id ?? null);
      setDoseValue(target.config ? String(target.config.baseDoseValue) : "");
      setUnit(target.config?.baseDoseUnit ?? "liters");
      setDescription(target.config?.description ?? "");
      const c = target.config;
      const n = (v: number | null | undefined) => (v != null ? String(v) : "");
      setGuide({ packSizeValue: n(c?.packSizeValue), waterLitersPerAcre: n(c?.waterLitersPerAcre), sprayCount: n(c?.sprayCount), sprayIntervalDays: n(c?.sprayIntervalDays), preHarvestDays: n(c?.preHarvestDays), ppeNotes: c?.ppeNotes ?? "", maxDoseValue: n(c?.maxDoseValue), maxApplicationsPerSeason: n(c?.maxApplicationsPerSeason), reentryHours: n(c?.reentryHours), mixingNotes: c?.mixingNotes ?? "", storageNotes: c?.storageNotes ?? "", restrictedUse: c?.restrictedUse ?? false, seedDosePer100kg: n(c?.seedDosePer100kg), stageMultipliers: (c?.stageMultipliers ?? []).map((e) => ({ name: e.name, multiplier: String(e.multiplier) })), targetMultipliers: (c?.targetMultipliers ?? []).map((e) => ({ name: e.name, kind: e.kind, multiplier: String(e.multiplier) })), incompatibleProductIds: c?.incompatibleProductIds ?? [], methods: c?.methods ?? ["foliar"], guidanceSource: c?.guidanceSource ?? "", guidanceVersion: c?.guidanceVersion ?? "", verify: !!c?.guidanceVerifiedAt });
      setTouched(false);
      setFormError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [open, target]);

  const doseCheck = parseBaseDoseValue(doseValue);
  const doseError = touched && !doseCheck.ok ? doseCheck.message : null;
  const productError = touched && !productId ? "Choose a product." : null;
  const guideCheck = parseGuidanceInput({ ...guide });
  const guideError = touched && !guideCheck.ok ? guideCheck.message : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    setFormError(null);
    if (!productId || !doseCheck.ok || !guideCheck.ok || submittingRef.current) {
      requestFocus();
      return;
    }
    submittingRef.current = true;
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
            ...guideCheck.value,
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
      toast.error(apiErrorMessage(err, "Could not save dosage config."));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit dosage config" : "Add dosage config"}</DialogTitle>
          <DialogDescription>
            The base dose is the amount per acre the Precision Dose Calculator starts from.
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <Field label="Product" required={!lockedProduct} error={productError ?? undefined} hint={lockedProduct ? "The product cannot be changed. Remove the config to start over." : undefined}>
            {(p) =>
              lockedProduct ? (
                <Input {...p} value={lockedProduct.name} readOnly disabled />
              ) : (
                <Combobox
                  {...p}
                  options={productOptions}
                  value={productId}
                  onValueChange={setProductId}
                  placeholder="Search products without dosage config"
                  emptyText={unconfigured.length === 0 ? "Every active product already has dosage config." : "No matching products."}
                  listLabel="Products without dosage config"
                />
              )
            }
          </Field>

          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-[1fr_9rem]">
            <Field label="Base dose (per acre)" required error={doseError ?? undefined}>
              {(p) => (
                <Input {...p} type="number" inputMode="decimal" min="0" step="any" value={doseValue} onChange={(e) => setDoseValue(e.target.value)} placeholder="2.5" className="font-mono text-sm font-semibold tabular-nums" />
              )}
            </Field>
            <Field label="Unit">
              {(p) => (
                <Select value={unit} onValueChange={(v) => setUnit(v as DosageUnitValue)} items={UNIT_ITEMS}>
                  <SelectTrigger id={p.id} className="w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 max-md:min-h-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
                    {UNIT_ITEMS.map((u) => (
                      <SelectItem key={u.value} value={u.value}>
                        {u.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>

          <Field label="Description" optional hint={`${description.length} / ${MAX_DESCRIPTION}`}>
            {(p) => (
              <Textarea {...p} value={description} maxLength={MAX_DESCRIPTION} rows={3} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Standard dose for wheat and maize." />
            )}
          </Field>

          <fieldset className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-muted/15 p-4 shadow-2xs">
            <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Application guidance (optional)</legend>
            <p className="text-xs leading-relaxed text-muted-foreground">Shown to farmers on the Precision Dose Calculator. Leave a field empty to hide it there.</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <GuideField label={`Pack size (${DOSAGE_UNIT_SYMBOLS[unit]})`} hint="Size of one pack you sell, so farmers get the number of packs to buy." value={guide.packSizeValue} onChange={(v) => setGuide((g) => ({ ...g, packSizeValue: v }))} placeholder="1" />
              <GuideField label="Spray water per acre (L)" hint="Gives the dose per spray tank." value={guide.waterLitersPerAcre} onChange={(v) => setGuide((g) => ({ ...g, waterLitersPerAcre: v }))} placeholder="200" />
              <GuideField label="Number of sprays" value={guide.sprayCount} onChange={(v) => setGuide((g) => ({ ...g, sprayCount: v }))} placeholder="2" />
              <GuideField label="Days between sprays" value={guide.sprayIntervalDays} onChange={(v) => setGuide((g) => ({ ...g, sprayIntervalDays: v }))} placeholder="14" />
              <GuideField label="Days before harvest" hint="Last spray this many days before harvest." value={guide.preHarvestDays} onChange={(v) => setGuide((g) => ({ ...g, preHarvestDays: v }))} placeholder="7" />
            </div>
            <Field label="Safety notes" optional hint={`${guide.ppeNotes.length} / ${MAX_PPE_NOTES}`}>
              {(p) => (
                <Textarea {...p} value={guide.ppeNotes} maxLength={MAX_PPE_NOTES} rows={2} onChange={(e) => setGuide((g) => ({ ...g, ppeNotes: e.target.value }))} placeholder="e.g. Wear gloves, mask and long sleeves. Keep children away." />
              )}
            </Field>
            <FieldError>{guideError}</FieldError>
          </fieldset>

          <fieldset className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-muted/15 p-4 shadow-2xs">
            <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Label limits and verification</legend>
            <p className="text-xs leading-relaxed text-muted-foreground">The calculator shows a dose only for products you have verified against the label. Saving without the verification box ticked switches the calculator off for this product until you tick it again.</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <GuideField label={`Label maximum dose per acre (${DOSAGE_UNIT_SYMBOLS[unit]})`} hint="The dose is never allowed above this." value={guide.maxDoseValue} onChange={(v) => setGuide((g) => ({ ...g, maxDoseValue: v }))} placeholder="5" />
              <GuideField label="Maximum applications per season" value={guide.maxApplicationsPerSeason} onChange={(v) => setGuide((g) => ({ ...g, maxApplicationsPerSeason: v }))} placeholder="3" />
              <GuideField label="Re-entry interval (hours)" value={guide.reentryHours} onChange={(v) => setGuide((g) => ({ ...g, reentryHours: v }))} placeholder="24" />
            </div>
            <div role="group" aria-label="Application methods" className="flex flex-wrap gap-2">
              {(["foliar", "soil", "drip", "seed"] as const).map((m) => (
                <label key={m} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-background/80 px-3 py-1.5 text-xs font-medium capitalize shadow-2xs transition-colors duration-150 hover:bg-muted/40 sm:min-h-9 motion-reduce:transition-none">
                  <input type="checkbox" className="size-4 accent-primary" checked={guide.methods.includes(m)} onChange={(e) => setGuide((g) => ({ ...g, methods: e.target.checked ? [...g.methods, m] : g.methods.filter((x) => x !== m) }))} />
                  {m === "foliar" ? "Foliar spray" : m === "soil" ? "Soil application" : m === "drip" ? "Drip / fertigation" : "Seed treatment"}
                </label>
              ))}
            </div>
            {guide.methods.includes("seed") ? <GuideField label={`Seed treatment rate per 100 kg of seed (${DOSAGE_UNIT_SYMBOLS[unit]})`} value={guide.seedDosePer100kg} onChange={(v) => setGuide((g) => ({ ...g, seedDosePer100kg: v }))} placeholder="200" /> : null}
            <RowEditor legend="Growth stages (optional)" hint="If you add stages, farmers must pick one and the dose is multiplied by it." rows={guide.stageMultipliers} onChange={(rows) => setGuide((g) => ({ ...g, stageMultipliers: rows }))} />
            <RowEditor legend="Targets: pest, disease, weed or nutrient (optional)" hint="If you add targets, farmers must pick one and the dose is multiplied by it." withKind rows={guide.targetMultipliers} onChange={(rows) => setGuide((g) => ({ ...g, targetMultipliers: rows }))} />
            {mixCandidates.filter((m) => m.id !== lockedProduct?.id).length > 0 ? (
              <fieldset className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-background/80 p-3 shadow-2xs">
                <legend className="px-1 text-xs font-semibold text-foreground">Do NOT mix in one tank with (optional)</legend>
                <p className="text-xs text-muted-foreground">Only what you tick here is shown to farmers as a warning. The calculator never claims two products are compatible.</p>
                <div className="flex max-h-32 flex-col overflow-y-auto">
                  {mixCandidates.filter((m) => m.id !== lockedProduct?.id).map((m) => (
                    <label key={m.id} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm transition-colors duration-150 hover:bg-muted/40 motion-reduce:transition-none"><input type="checkbox" className="size-4 accent-primary" checked={guide.incompatibleProductIds.includes(m.id)} onChange={(e) => setGuide((g) => ({ ...g, incompatibleProductIds: e.target.checked ? [...g.incompatibleProductIds, m.id] : g.incompatibleProductIds.filter((x) => x !== m.id) }))} />{m.name}</label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <Field label="Mixing warnings" optional hint={`${guide.mixingNotes.length} / 500`}>
              {(p) => <Textarea {...p} value={guide.mixingNotes} maxLength={500} rows={2} onChange={(e) => setGuide((g) => ({ ...g, mixingNotes: e.target.value }))} placeholder="e.g. Do not mix with alkaline products." />}
            </Field>
            <Field label="Storage and disposal" optional hint={`${guide.storageNotes.length} / 500`}>
              {(p) => <Textarea {...p} value={guide.storageNotes} maxLength={500} rows={2} onChange={(e) => setGuide((g) => ({ ...g, storageNotes: e.target.value }))} placeholder="e.g. Store locked, cool and dry. Triple-rinse empty containers." />}
            </Field>
            <Field label="Guidance source" optional hint="Label, registration number or advisory the numbers come from.">
              {(p) => <Input {...p} value={guide.guidanceSource} maxLength={200} onChange={(e) => setGuide((g) => ({ ...g, guidanceSource: e.target.value }))} placeholder="e.g. Product label, 2026 edition" />}
            </Field>
            <Field label="Guidance version" optional>
              {(p) => <Input {...p} value={guide.guidanceVersion} maxLength={60} onChange={(e) => setGuide((g) => ({ ...g, guidanceVersion: e.target.value }))} placeholder="e.g. v3" />}
            </Field>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-sm transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none"><input type="checkbox" className="size-4 accent-primary" checked={guide.restrictedUse} onChange={(e) => setGuide((g) => ({ ...g, restrictedUse: e.target.checked }))} />Restricted-use product (farmers see a licence notice)</label>
            <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-border/60 bg-background/70 px-3 py-2.5 text-sm font-medium transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none"><input type="checkbox" className="mt-1 size-4 accent-primary" checked={guide.verify} onChange={(e) => setGuide((g) => ({ ...g, verify: e.target.checked }))} />I have checked these numbers against the product label and they are correct.</label>
          </fieldset>

          {formError && (
            <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive [overflow-wrap:anywhere]">
              {formError}
            </p>
          )}

          <DialogFooter className="sticky -bottom-6 z-10 -mx-6 -mb-6 mt-1 border-t bg-card px-6 py-4 sm:-bottom-7 sm:-mx-7 sm:-mb-7 sm:px-7 max-sm:-bottom-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:-mb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <DialogClose render={<Button type="button" variant="ghost" className="rounded-xl" />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting} className="rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : isEdit ? "Save changes" : "Add config"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface GuideState {
  packSizeValue: string; waterLitersPerAcre: string; sprayCount: string; sprayIntervalDays: string; preHarvestDays: string; ppeNotes: string;
  maxDoseValue: string; maxApplicationsPerSeason: string; reentryHours: string; mixingNotes: string; storageNotes: string;
  restrictedUse: boolean; seedDosePer100kg: string; stageMultipliers: { name: string; multiplier: string }[]; targetMultipliers: { name: string; kind: string; multiplier: string }[]; incompatibleProductIds: string[]; methods: string[]; guidanceSource: string; guidanceVersion: string; verify: boolean;
}
const EMPTY_GUIDE_STATE: GuideState = { packSizeValue: "", waterLitersPerAcre: "", sprayCount: "", sprayIntervalDays: "", preHarvestDays: "", ppeNotes: "", maxDoseValue: "", maxApplicationsPerSeason: "", reentryHours: "", mixingNotes: "", storageNotes: "", restrictedUse: false, seedDosePer100kg: "", stageMultipliers: [], targetMultipliers: [], incompatibleProductIds: [], methods: ["foliar"], guidanceSource: "", guidanceVersion: "", verify: false };

function RowEditor({ legend, hint, rows, onChange, withKind = false }: { legend: string; hint: string; rows: { name: string; kind?: string; multiplier: string }[]; onChange: (rows: { name: string; kind: string; multiplier: string }[]) => void; withKind?: boolean }) {
  const norm = rows.map((r) => ({ name: r.name, kind: r.kind ?? "pest", multiplier: r.multiplier }));
  const set = (i: number, patch: Partial<{ name: string; kind: string; multiplier: string }>) => onChange(norm.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <fieldset className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-background/80 p-3 shadow-2xs">
      <legend className="px-1 text-xs font-semibold text-foreground">{legend}</legend>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {norm.map((r, i) => (
        <div key={i} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_7rem_5rem_auto]">
          <Input aria-label={`${legend} name ${i + 1}`} value={r.name} maxLength={40} onChange={(e) => set(i, { name: e.target.value })} placeholder={withKind ? "e.g. Late blight" : "e.g. Flowering"} />
          {withKind ? (
            <select aria-label={`Kind ${i + 1}`} value={r.kind} onChange={(e) => set(i, { kind: e.target.value })} className="h-9 rounded-lg border border-border/80 bg-background px-2 text-xs font-medium shadow-2xs">
              <option value="pest">Pest</option><option value="disease">Disease</option><option value="weed">Weed</option><option value="nutrient">Nutrient</option>
            </select>
          ) : null}
          <Input aria-label={`Multiplier ${i + 1}`} inputMode="decimal" value={r.multiplier} onChange={(e) => set(i, { multiplier: e.target.value })} placeholder="x1.0" className="font-mono text-sm tabular-nums" />
          <Button type="button" variant="ghost" size="sm" className="rounded-lg text-xs text-destructive hover:bg-destructive/10 hover:text-destructive" aria-label={`Remove ${r.name || "row"}`} onClick={() => onChange(norm.filter((_, j) => j !== i))}>Remove</Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="self-start rounded-lg border-border/80 text-xs font-semibold shadow-2xs" onClick={() => onChange([...norm, { name: "", kind: "pest", multiplier: "1" }])}>Add row</Button>
    </fieldset>
  );
}

function GuideField({ label, hint, value, onChange, placeholder }: { label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <Field label={label} hint={hint} optional>
      {(p) => <Input {...p} type="number" inputMode="decimal" min="0" step="any" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="font-mono text-sm tabular-nums" />}
    </Field>
  );
}
