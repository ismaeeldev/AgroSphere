"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorCode } from "@/lib/editor/api-client";
import { paletteById, themeVarsFor, warningsFor, type Palette } from "@/lib/editor/brand-preview";
import { canvasLink } from "@/lib/editor/canvas-link";
import { t } from "@/lib/editor/strings";
import { BRAND_FONT_PAIRS, BRAND_PALETTES } from "@/lib/theme/brand-presets";
import { toast } from "@/lib/toast";
import { useEditorStore } from "@/stores/editorStore";

// 17.11 Brand tab: palette presets and font pairs (closed lists). Picking a palette PREVIEWS it on the canvas through the bridge's `apply-theme` message (nothing is
// saved); "Apply" posts the preset (POST settings/branding/preset), "Reset preview" restores the saved colours. Contrast warnings never block.
type Saved = { theme: Palette & { fontFamily?: string }; version: string };

export function BrandPanel({ readOnly }: { readOnly: boolean }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [palette, setPalette] = useState<string | null>(null);
  const [pair, setPair] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const announce = useEditorStore((s) => s.announce);
  const savedRef = useRef<Saved | null>(null);
  useEffect(() => {
    let live = true;
    void api<Saved>("GET", "/api/dashboard/settings/branding").then((r) => { if (live && r.ok && r.body) { setSaved(r.body); savedRef.current = r.body; } });
    return () => {
      live = false;
      const s = savedRef.current; // leaving the tab ends an unsaved preview
      if (s) canvasLink.send?.("apply-theme", { vars: themeVarsFor(s.theme) });
    };
  }, []);

  const chosen = palette ? paletteById(palette) : null;
  const warns = chosen ? warningsFor(chosen) : [];
  const preview = (id: string) => {
    setPalette(id);
    const p = paletteById(id);
    if (p) canvasLink.send?.("apply-theme", { vars: themeVarsFor(p) });
    announce(t("brand.previewing", { name: p?.label ?? id }));
  };
  const reset = () => {
    setPalette(null);
    setPair(null);
    if (saved) canvasLink.send?.("apply-theme", { vars: themeVarsFor(saved.theme) });
  };
  const apply = async () => {
    setBusy(true);
    const r = await api<Saved>("POST", "/api/dashboard/settings/branding/preset", { ...(palette ? { palette } : {}), ...(pair ? { fontPair: pair } : {}), ...(saved ? { expectedVersion: saved.version } : {}) });
    setBusy(false);
    if (r.ok && r.body) {
      const next = { theme: r.body.theme, version: r.body.version };
      setSaved(next);
      savedRef.current = next;
      setPalette(null);
      setPair(null);
      toast.success(t("brand.applied"));
      return;
    }
    toast.error(t(errorCode(r) === "stale_edit" ? "brand.stale" : "brand.failed"));
  };

  return (
    <div className="flex flex-col gap-4" data-testid="brand-panel">
      <h3 className="text-sm font-medium">{t("brand.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("brand.intro")}</p>
      <div role="radiogroup" aria-label={t("brand.palette")} className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("brand.palette")}</span>
        {BRAND_PALETTES.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={palette === p.id} disabled={readOnly} data-palette={p.id} onClick={() => preview(p.id)} className={`flex min-h-9 items-center gap-2 rounded-md border px-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11 ${palette === p.id ? "border-primary bg-muted" : "bg-card hover:bg-muted"}`}>
            <span className="flex" aria-hidden="true">{[p.primaryColor, p.secondaryColor, p.accentColor].map((c) => <span key={c} className="size-5 border border-border/60 first:rounded-s-full last:rounded-e-full" style={{ background: c }} />)}</span>
            <span className="flex-1 truncate">{p.label}</span>
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label={t("brand.fonts")} className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("brand.fonts")}</span>
        {BRAND_FONT_PAIRS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={pair === p.id} disabled={readOnly} data-pair={p.id} onClick={() => setPair(p.id)} className={`min-h-9 rounded-md border px-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11 ${pair === p.id ? "border-primary bg-muted" : "bg-card hover:bg-muted"}`}>{p.label}</button>
        ))}
        <p className="text-xs text-muted-foreground">{t("brand.fontNote")}</p>
      </div>
      {warns.length ? (
        <ul className="flex flex-col gap-1" data-testid="brand-warnings">
          {warns.map((w) => <li key={w.field} className="flex items-start gap-2 text-xs"><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning-ink" aria-hidden="true" />{t("brand.contrast")} {w.message}</li>)}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={readOnly || busy || (!palette && !pair)} onClick={() => void apply()}>{t("brand.apply")}</Button>
        <Button size="sm" variant="outline" disabled={!palette && !pair} onClick={reset}>{t("brand.reset")}</Button>
      </div>
    </div>
  );
}
