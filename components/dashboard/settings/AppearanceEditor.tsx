"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Info, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { FormFooter, FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { isHexColor } from "@/lib/cms/shared";
import { expandHex, readableForeground } from "@/lib/theme/contrast";
import { ColorField } from "./ColorField";
import { FOCUS_RING, cmsRequest } from "./cms-client";

// Module 9.7 - Dashboard appearance. A NULL color in the database = "Match my Storefront color".
// Toggles and color edits only change LOCAL form state; the single "Save changes" button is the only
// thing that writes (and the only thing that ever changes the real tokens), so the preview uses inline
// style exclusively.

type ColorKey = "primaryColor" | "secondaryColor" | "accentColor";
export type DashboardColors = Record<ColorKey, string | null>;
type FormState = Record<ColorKey, { match: boolean; custom: string }>;

const FIELDS: { key: ColorKey; label: string; hint: string }[] = [
  { key: "primaryColor", label: "Primary", hint: "Buttons and key surfaces in your Dashboard." },
  { key: "secondaryColor", label: "Secondary", hint: "Active navigation, icons and focus rings." },
  { key: "accentColor", label: "Accent", hint: "Highlights and small badges." },
];

const BANNER_KEY = "agrosphere:dashboard-appearance-banner-dismissed";

const bannerListeners = new Set<() => void>();
function subscribeBanner(cb: () => void) {
  bannerListeners.add(cb);
  return () => bannerListeners.delete(cb);
}
function readBannerDismissed() {
  try {
    return sessionStorage.getItem(BANNER_KEY) === "1";
  } catch {
    return false;
  }
}

function toForm(saved: DashboardColors, storefront: Record<ColorKey, string>): FormState {
  const f = {} as FormState;
  for (const { key } of FIELDS) {
    f[key] = saved[key] ? { match: false, custom: saved[key]! } : { match: true, custom: storefront[key] };
  }
  return f;
}

function toPayload(form: FormState): DashboardColors {
  const p = {} as DashboardColors;
  for (const { key } of FIELDS) p[key] = form[key].match ? null : expandHex(form[key].custom).toUpperCase();
  return p;
}

export function AppearanceEditor({ initial, storefront }: { initial: DashboardColors; storefront: Record<ColorKey, string> }) {
  const router = useRouter();
  const [saved, setSaved] = useState<DashboardColors>(initial);
  const [form, setForm] = useState<FormState>(() => toForm(initial, storefront));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // sessionStorage-backed, so the notice reappears in every new session. Server snapshot = shown.
  const bannerDismissed = useSyncExternalStore(subscribeBanner, readBannerDismissed, () => false);
  const bannerOpen = !bannerDismissed;

  const dismissBanner = () => {
    try {
      sessionStorage.setItem(BANNER_KEY, "1");
    } catch {
      /* ignore */
    }
    bannerListeners.forEach((l) => l());
  };

  const payload = toPayload(form);
  const dirty = JSON.stringify(payload) !== JSON.stringify(saved);
  const allValid = FIELDS.every(({ key }) => form[key].match || isHexColor(form[key].custom));

  // Local state only; `custom` is remembered while Match is on so toggling back restores the last pick.
  const setMatch = (key: ColorKey, match: boolean) => setForm((p) => ({ ...p, [key]: { ...p[key], match } }));
  const setValue = (key: ColorKey, custom: string) => setForm((p) => ({ ...p, [key]: { ...p[key], custom } }));

  async function save() {
    if (saving || !dirty || !allValid) return;
    setErrors({});
    setFormError(null);
    setSaving(true);
    const res = await cmsRequest<{ theme: DashboardColors }>("/api/dashboard/settings/appearance", "PATCH", payload);
    setSaving(false);
    if (!res.ok) {
      if (res.error.fields) setErrors(res.error.fields);
      setFormError(res.error.fields ? "Fix the highlighted fields and save again." : res.error.message);
      toast.error(res.error.message);
      return;
    }
    setSaved(res.data.theme);
    setForm(toForm(res.data.theme, storefront));
    toast.success("Dashboard colors saved.");
    router.refresh(); // re-render the shell so the new tokens apply immediately
  }

  const eff = (key: ColorKey) =>
    form[key].match ? storefront[key] : isHexColor(form[key].custom) ? expandHex(form[key].custom) : (saved[key] ?? storefront[key]);
  const primary = eff("primaryColor");
  const secondary = eff("secondaryColor");

  return (
    <div className="flex flex-col gap-6">
      {bannerOpen && (
        <div role="note" className="flex items-start gap-3.5 rounded-xl border border-border/80 bg-muted/40 p-3.5 text-sm text-muted-foreground shadow-2xs backdrop-blur-xs">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="flex-1 leading-relaxed">
            These colors apply to <strong className="font-semibold text-foreground">your Dashboard only</strong>. Your Storefront&apos;s colors are
            set separately under Brand and theme.
          </p>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss this notice"
            className={cn("-m-1 rounded-lg p-1.5 outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground motion-reduce:transition-none", FOCUS_RING)}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <aside data-cms-sticky className="order-first lg:order-last lg:col-span-1">
          <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-xs backdrop-blur-xs lg:sticky lg:top-6" role="group" aria-label="Live preview">
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Live preview</p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
                Dashboard
              </span>
            </div>
            <div className="flex h-44 overflow-hidden rounded-xl border border-border/80 bg-background shadow-2xs">
              <div className="flex w-16 shrink-0 flex-col items-center gap-3 border-r bg-card py-3" aria-hidden="true">
                <div className="size-6 rounded-md" style={{ backgroundColor: `color-mix(in srgb, ${secondary} 18%, transparent)`, outline: `2px solid ${secondary}` }} />
                <div className="size-6 rounded-md bg-muted" />
                <div className="size-6 rounded-md bg-muted" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-10 items-center justify-between border-b px-3" aria-hidden="true">
                  <div className="h-2 w-16 rounded bg-muted" />
                  <div className="size-5 rounded-full bg-muted" />
                </div>
                <div className="flex flex-1 flex-col items-start justify-center gap-3 p-3">
                  <div className="h-2 w-24 rounded bg-muted" aria-hidden="true" />
                  <Button type="button" tabIndex={-1} size="sm" style={{ backgroundColor: primary, color: readableForeground(primary) }}>
                    Add product
                  </Button>
                  <Button type="button" tabIndex={-1} size="sm" variant="outline" style={{ borderColor: secondary, color: secondary }}>
                    Secondary
                  </Button>
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Updates as you edit. Nothing changes in your Dashboard until you save.</p>
          </div>
        </aside>

        <form className="space-y-5 lg:col-span-2" noValidate onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
          <FormSectionCard
            id="appearance-colors"
            title="Dashboard colors"
            description="Leave Match my Storefront color on to follow your Storefront. Turn it off to set a color for the Dashboard alone."
          >
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            {FIELDS.map((f) => {
              const st = form[f.key];
              const switchId = `match-${f.key}`;
              return (
                <div key={f.key} className="space-y-3">
                  <ColorField
                    label={f.label}
                    hint={f.hint}
                    value={st.match ? storefront[f.key] : st.custom}
                    onChange={(v) => setValue(f.key, v)}
                    invalid={!!errors[f.key]}
                    disabled={st.match || saving}
                    disabledNote={st.match ? "Following your Storefront color." : undefined}
                  />
                  <div className="flex min-h-11 items-center gap-2">
                    <Switch
                      disabled={saving}
                      id={switchId}
                      checked={st.match}
                      onCheckedChange={(c) => setMatch(f.key, c)}
                      aria-label={`Match my Storefront color for ${f.label.toLowerCase()}`}
                    />
                    <Label htmlFor={switchId} className="flex-1 cursor-pointer whitespace-nowrap text-xs font-normal leading-snug">
                      Match my Storefront color
                    </Label>
                  </div>
                </div>
              );
            })}
          </div>
          </FormSectionCard>
          <FormFooter
            dirty={dirty}
            saving={saving}
            error={formError}
            disabled={!allValid}
            onDiscard={() => { setForm(toForm(saved, storefront)); setErrors({}); setFormError(null); }}
          />
        </form>
      </div>
    </div>
  );
}
