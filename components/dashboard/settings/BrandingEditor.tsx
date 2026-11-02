/* eslint-disable @next/next/no-img-element */
"use client";

import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FONT_OPTIONS } from "@/lib/theme/font-options";
import { isHexColor } from "@/lib/cms/shared";
import { readableForeground } from "@/lib/theme/contrast";
import { ColorField } from "./ColorField";
import { CmsImageSlot } from "./CmsImageSlot";
import { FOCUS_RING, cmsRequest } from "./cms-client";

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
  fontFamilies,
}: {
  initial: BrandingValues;
  /** font-family CSS per option (resolved server-side so Lora's next/font face is on the page). */
  fontFamilies: Record<string, string>;
}) {
  const [saved, setSaved] = useState<BrandingValues>(initial);
  const [values, setValues] = useState<BrandingValues>(initial);
  const [saving, setSaving] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(saved), [values, saved]);
  const allValid = isHexColor(values.primaryColor) && isHexColor(values.secondaryColor) && isHexColor(values.accentColor);
  const set = <K extends keyof BrandingValues>(k: K, v: BrandingValues[K]) => setValues((p) => ({ ...p, [k]: v }));
  const busyDelta = (b: boolean) => setUploadBusy((n) => Math.max(0, n + (b ? 1 : -1)));

  async function save() {
    setErrors({});
    setSaving(true);
    const res = await cmsRequest<{ theme: BrandingValues }>("/api/dashboard/settings/branding", "PUT", values);
    setSaving(false);
    if (!res.ok) {
      if (res.error.fields) setErrors(res.error.fields);
      toast.error(res.error.message);
      return;
    }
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
        <div className="rounded-xl border bg-card p-4 shadow-sm lg:sticky lg:top-6" aria-label="Live preview">
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Live preview</p>
          <div className="overflow-hidden rounded-lg border" style={{ fontFamily: preview.font }}>
            <div className="flex h-12 items-center gap-3 border-b bg-background px-3">
              {values.logoUrl ? (
                <img src={values.logoUrl} alt="Logo preview" className="h-7 w-auto max-w-[90px] object-contain" />
              ) : (
                <div className="size-7 shrink-0 rounded bg-muted" aria-hidden="true" />
              )}
              <span className="text-xs text-muted-foreground">Products</span>
              <span className="text-xs text-muted-foreground">Nearby Help</span>
              <span className="text-xs text-muted-foreground">Contact</span>
            </div>
            <div className="space-y-4 p-4">
              <h2 className="text-xl font-bold leading-tight">
                Healthy Crops, Better <span style={{ color: preview.accent }}>Yields</span>
              </h2>
              <Button type="button" tabIndex={-1} style={{ backgroundColor: preview.primary, color: readableForeground(preview.primary) }}>
                Shop Now
              </Button>
            </div>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Updates as you type. Nothing changes on your storefront until you save.</p>
        </div>
      </aside>

      <div className="space-y-6 lg:col-span-2">
        <section className="space-y-5 rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Colors</h2>
          {COLOR_FIELDS.map((f) => (
            <ColorField key={f.key} label={f.label} hint={f.hint} value={values[f.key]} onChange={(v) => set(f.key, v)} invalid={!!errors[f.key]} />
          ))}
        </section>

        <section className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Typeface</h2>
          <div className="space-y-1.5">
            <Label htmlFor="font-family">Font family</Label>
            <Select
              value={values.fontFamily}
              onValueChange={(v) => v && set("fontFamily", v)}
              items={FONT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            >
              <SelectTrigger id="font-family" className={cn("w-full sm:w-64", FOCUS_RING)}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FONT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.fontFamily && <p className="text-xs text-destructive">{errors.fontFamily}</p>}
          </div>
        </section>

        <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Logo and favicon</h2>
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
        </section>

        <div className="flex items-center gap-3">
          <Button type="button" onClick={save} disabled={saving || !dirty || !allValid || uploadBusy > 0} className={cn("min-w-28", FOCUS_RING)}>
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Saving
              </>
            ) : (
              "Save changes"
            )}
          </Button>
          {dirty && !saving && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
        </div>
      </div>
    </div>
  );
}
