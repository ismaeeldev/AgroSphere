"use client";

/* eslint-disable @next/next/no-img-element */

import { useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { FieldError, FormFooter, FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FONT_OPTIONS } from "@/lib/theme/font-options";
import { isHexColor } from "@/lib/cms/shared";
import { readableForeground } from "@/lib/theme/contrast";
import { ColorField } from "./ColorField";
import { CmsImageSlot } from "./CmsImageSlot";
import { FOCUS_RING, cmsRequest, isStaleError } from "./cms-client";
import { StaleEditBanner } from "@/components/dashboard/forms/StaleEditBanner";

export interface BrandingValues {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  logoUrl: string | null;
  faviconUrl: string | null;
}

type ColorKey = "primaryColor" | "secondaryColor" | "accentColor";

const COLOR_FIELDS: { key: ColorKey; label: string; hint: string }[] = [
  { key: "primaryColor", label: "Primary color", hint: "Buttons, links and key surfaces." },
  { key: "secondaryColor", label: "Secondary color", hint: "Highlights, icons and focus rings." },
  { key: "accentColor", label: "Accent color", hint: "Emphasized words and small badges." },
];

export function BrandingEditor({
  initial,
  version: initialVersion,
  defaults,
  fontFamilies,
}: {
  initial: BrandingValues;
  /** Optimistic-concurrency token of the stored theme (its updatedAt, or "none"). */
  version: string;
  /** The platform default colours and font (the "Reset to default" target). */
  defaults: Pick<BrandingValues, "primaryColor" | "secondaryColor" | "accentColor" | "fontFamily">;
  /** font-family CSS per option (resolved server-side so Lora's next/font face is on the page). */
  fontFamilies: Record<string, string>;
}) {
  const [saved, setSaved] = useState<BrandingValues>(initial);
  const [values, setValues] = useState<BrandingValues>(initial);
  const [saving, setSaving] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [version, setVersion] = useState(initialVersion);
  const [stale, setStale] = useState(false);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(saved), [values, saved]);
  const allValid = isHexColor(values.primaryColor) && isHexColor(values.secondaryColor) && isHexColor(values.accentColor);
  const set = <K extends keyof BrandingValues>(k: K, v: BrandingValues[K]) => setValues((p) => ({ ...p, [k]: v }));
  const busyDelta = (b: boolean) => setUploadBusy((n) => Math.max(0, n + (b ? 1 : -1)));

  async function save(overwrite = false) {
    if (saving || !dirty || !allValid || uploadBusy > 0) return;
    setErrors({});
    setFormError(null);
    setSaving(true);
    const res = await cmsRequest<{ theme: BrandingValues; version: string }>("/api/dashboard/settings/branding", "PUT", overwrite ? values : { ...values, expectedVersion: version });
    setSaving(false);
    if (!res.ok && isStaleError(res.error)) {
      setStale(true);
      return;
    }
    if (!res.ok) {
      if (res.error.fields) setErrors(res.error.fields);
      setFormError(res.error.fields ? "Fix the highlighted fields and save again." : res.error.message);
      toast.error(res.error.message);
      return;
    }
    setStale(false);
    setVersion(res.data.version);
    setSaved(res.data.theme);
    setValues(res.data.theme);
    toast.success("Brand saved. Your storefront shows it right away.");
  }

  const preview = {
    primary: isHexColor(values.primaryColor) ? values.primaryColor : saved.primaryColor,
    accent: isHexColor(values.accentColor) ? values.accentColor : saved.accentColor,
    font: fontFamilies[values.fontFamily],
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      {/* Preview first on mobile (summary above the form), sticky third column from lg. */}
      <aside data-cms-sticky className="order-first lg:order-last lg:col-span-1">
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-xs backdrop-blur-xs lg:sticky lg:top-6" aria-label="Live preview">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Live preview</p>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              Interactive
            </span>
          </div>
          <div className="overflow-hidden rounded-xl border border-border/80 bg-background shadow-2xs" style={{ fontFamily: preview.font }}>
            <div className="flex h-12 items-center gap-3 border-b border-border/60 bg-card/80 px-3.5">
              {values.logoUrl ? (
                <img src={values.logoUrl} alt="Logo preview" className="h-7 w-auto max-w-[90px] object-contain" />
              ) : (
                <div className="size-7 shrink-0 rounded-md border border-border/70 bg-muted/60" aria-hidden="true" />
              )}
              <span className="text-xs font-medium text-muted-foreground">Products</span>
              <span className="text-xs font-medium text-muted-foreground">Nearby Help</span>
              <span className="text-xs font-medium text-muted-foreground">Contact</span>
            </div>
            <div className="space-y-4 p-4">
              <h2 className="text-xl font-bold leading-tight">
                Healthy Crops, Better <span style={{ color: preview.accent }}>Yields</span>
              </h2>
              <Button type="button" tabIndex={-1} className="rounded-lg shadow-xs" style={{ backgroundColor: preview.primary, color: readableForeground(preview.primary) }}>
                Shop Now
              </Button>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Updates as you type. Nothing changes on your storefront until you save.</p>
        </div>
      </aside>

      <form className="space-y-6 lg:col-span-2" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <FormSectionCard id="branding-colors" title="Colors" description="Your storefront palette. Tenant colours drive every accent." className="[&>div]:gap-5">
          {COLOR_FIELDS.map((f) => (
            <ColorField key={f.key} label={f.label} hint={f.hint} value={values[f.key]} onChange={(v) => set(f.key, v)} invalid={!!errors[f.key]} />
          ))}
        </FormSectionCard>

        <FormSectionCard id="branding-typeface" title="Typeface" description="One font family for headings and body text.">
          <div className="space-y-1.5">
            <Label htmlFor="font-family">Font family</Label>
            <Select
              value={values.fontFamily}
              onValueChange={(v) => v && set("fontFamily", v)}
              items={FONT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            >
              <SelectTrigger id="font-family" className={cn("w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 sm:w-64 motion-reduce:transition-none", FOCUS_RING)} aria-invalid={!!errors.fontFamily} aria-describedby={errors.fontFamily ? "font-family-error" : undefined}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
                {FONT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError id="font-family-error" message={errors.fontFamily} />
          </div>
        </FormSectionCard>

        <FormSectionCard id="branding-logo" title="Logo and favicon" description="Shown in the storefront navbar, footer and browser tab.">
          <div className="flex flex-wrap gap-6">
            <CmsImageSlot
              label="Logo"
              shape="wide"
              value={values.logoUrl}
              onChange={(u) => set("logoUrl", u)}
              onBusyChange={busyDelta}
              hint="Shown in your storefront navbar and footer. PNG, JPEG or WEBP, up to 5 MB."
              error={errors.logoUrl}
            />
            <CmsImageSlot
              label="Favicon"
              shape="square"
              value={values.faviconUrl}
              onChange={(u) => set("faviconUrl", u)}
              onBusyChange={busyDelta}
              hint="Browser tab icon. Square image."
              error={errors.faviconUrl}
            />
          </div>
        </FormSectionCard>

        {stale && <StaleEditBanner message="Someone else saved your brand settings since you opened this page. Reload to see theirs, or save yours to replace them." onReload={() => window.location.reload()} onOverwrite={() => void save(true)} busy={saving} />}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground">
          <span>Go back to the AgroSphere default colours and typeface (your logo and favicon are kept).</span>
          <Button type="button" size="sm" variant="outline" onClick={() => setValues((p) => ({ ...p, ...defaults }))} disabled={values.primaryColor.toUpperCase() === defaults.primaryColor.toUpperCase() && values.secondaryColor.toUpperCase() === defaults.secondaryColor.toUpperCase() && values.accentColor.toUpperCase() === defaults.accentColor.toUpperCase() && values.fontFamily === defaults.fontFamily}>Reset to default</Button>
        </div>
        <FormFooter
          dirty={dirty}
          saving={saving}
          error={formError}
          disabled={!allValid || uploadBusy > 0}
          onDiscard={() => { setValues(saved); setErrors({}); setFormError(null); }}
        />
      </form>
    </div>
  );
}
