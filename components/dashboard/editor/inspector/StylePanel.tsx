"use client";

import { useEffect, useId, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { t } from "@/lib/editor/strings";
import { fetchMedia, knownAvgColor, type MediaItemView } from "@/lib/editor/media-client";
import { errorForPath, hasUnattributedError, setStyle, styleFieldErrors, styleOf, valueAt, warningChips } from "@/lib/editor/style-panel";
import { ALIGN_TOKENS, BUTTON_VARIANTS, RADIUS_TOKENS, SPACING_TOKENS, TEXT_SIZE_TOKENS, WIDTH_TOKENS } from "@/lib/cms/style-schema";
import type { ThemeColors } from "@/lib/cms/style-resolve";
import { useEditorStore } from "@/stores/editorStore";
import { ColorPicker, FieldError, Group, NumberStepper, Segmented, type ColorValue, type SegLook } from "./controls";

// Module 17.7 Style tab body. Every change is a typed command (set-style / reset-style) through the store's dispatch, so it is undoable with inverse
// patches and previews live. Only validated tokens are written; the command layer re-validates with parseStyle.

function BackgroundImagePicker({ onPick, current, disabled, error }: { onPick: (url: string) => void; current?: string; disabled?: boolean; error?: string }) {
  const errId = useId();
  const [items, setItems] = useState<MediaItemView[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || items) return;
    let live = true;
    void fetchMedia({}).then((r) => { if (live) setItems(r?.items ?? []); });
    return () => { live = false; };
  }, [open, items]);
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={disabled} aria-expanded={open} aria-describedby={error ? errId : undefined} data-testid="style-bg-image-button" onClick={() => setOpen((o) => !o)} className="min-h-8 self-start rounded-md border bg-card px-3 text-xs hover:bg-muted max-md:min-h-11">
        {current ? t("style.bg.change") : t("style.bg.pick")}
      </button>
      {error ? <FieldError id={errId} message={error} /> : null}
      {open ? (
        items === null ? (
          <p role="status" className="text-xs text-muted-foreground">{t("style.bg.loading")}</p>
        ) : items.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("style.bg.empty")}</p>
        ) : (
          <ul className="grid grid-cols-3 gap-1.5">
            {items.slice(0, 12).map((m) => (
              <li key={m.id}>
                <button type="button" aria-pressed={current === m.url} onClick={() => onPick(m.url)} className="block aspect-square w-full overflow-hidden rounded-md border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-primary/40">
                  {/* eslint-disable-next-line @next/next/no-img-element -- editor-only thumbnail of the tenant's own upload */}
                  <img src={m.url} alt="" className="size-full object-cover" loading="lazy" />
                </button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

export function StylePanel({ sectionKey, theme }: { sectionKey: string; theme?: ThemeColors }) {
  const doc = useEditorStore((s) => s.doc);
  const dispatch = useEditorStore((s) => s.dispatch);
  const readOnly = useEditorStore((s) => s.readOnly);
  const style = styleOf(doc, sectionKey);
  const serverErrors = useEditorStore((s) => s.saveErrors);
  // Server refusals are shown on the control they belong to; the general notice stays only for refusals no control owns (e.g. the whole style, device visibility).
  const fe = styleFieldErrors(serverErrors, sectionKey);
  const CONTROL_PATHS: string[][] = [["background", "type"], ["background", "color"], ["background", "imageUrl"], ["background", "overlay"], ["background", "position"], ["background", "size"], ["background", "fixed"], ["text", "color"], ["text", "align"], ["text", "size"], ["spacing"], ["width"], ["radius"], ["button", "variant"], ["button", "color"]];
  const refused = hasUnattributedError(fe, CONTROL_PATHS) || (!Object.keys(fe).length && Object.keys(serverErrors).some((k) => k.startsWith(`sections.${sectionKey}.style`) || k.startsWith(`sections.${sectionKey}.deviceVisibility`)));
  const set = (path: string[], value: unknown) => dispatch(setStyle(sectionKey, path, value));
  const bgType = (valueAt(style, ["background", "type"]) as "none" | "color" | "image" | undefined) ?? "none";
  const bgColor = valueAt(style, ["background", "color"]) as ColorValue;
  const hexOf = (v: ColorValue) => (typeof v === "string" && v !== "auto" ? v : undefined);
  const textColor = valueAt(style, ["text", "color"]) as ColorValue;
  const imageUrl = valueAt(style, ["background", "imageUrl"]) as string | undefined;
  const overlay = (valueAt(style, ["background", "overlay", "opacity"]) as number | undefined) ?? 0;
  // the stored average colour of the chosen photo (media list); looked up once when the page loads with a photo already set
  const [avgTick, setAvgTick] = useState(0);
  useEffect(() => {
    if (bgType !== "image" || !imageUrl || knownAvgColor(imageUrl) !== undefined) return;
    let live = true;
    void fetchMedia({ q: imageUrl.split("/").pop()?.split(".")[0] }).then(() => live && setAvgTick((n) => n + 1));
    return () => { live = false; };
  }, [bgType, imageUrl]);
  void avgTick;
  const chips = warningChips(style, theme, { avgColor: bgType === "image" ? knownAvgColor(imageUrl) ?? null : null });
  const hasStyle = Object.keys(style).filter((k) => k !== "images").length > 0;
  const enumSeg = <T extends string>(label: string, path: string[], options: readonly T[], testId: string, look: SegLook = "text") => (
    <Segmented<T> look={look} label={label} testId={testId} error={errorForPath(fe, path)} disabled={readOnly} options={options} value={valueAt(style, path) as T | undefined} onChange={(v) => set(path, v)} />
  );
  return (
    <div className="flex flex-col gap-3" data-testid="style-panel">
      <h2 className="sr-only">{t("style.title")}</h2>
      {refused ? <p role="alert" data-testid="style-save-error" className="rounded-md bg-warning/10 p-2 text-xs text-warning-ink">{t("save.error")}</p> : null}

      {chips.length > 0 ? (
        <ul className="flex flex-col gap-1.5" aria-label={t("style.warn.region")} data-testid="style-warnings">
          {chips.map((c, i) => (
            <li key={`${c.code}-${i}`} role={c.severity === "hard_failure" ? "alert" : undefined} className="flex flex-col gap-1.5 rounded-md border border-warning bg-warning/10 p-2 text-xs">
              <span className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span>{t(c.id, { ratio: c.ratio ?? 0, need: c.need ?? 4.5 })}</span></span>
              {c.fix ? (
                <button type="button" disabled={readOnly} onClick={() => (c.fix === "auto" ? set(["text", "color"], "auto") : set(["background", "overlay"], { color: "#000000", opacity: 0.5 }))} className="min-h-8 self-start rounded-md border bg-card px-2 hover:bg-muted max-md:min-h-11">
                  {c.fix === "auto" ? t("style.fix.auto") : t("style.fix.overlay")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <Group title={t("style.group.background")}>
        <Segmented<"none" | "color" | "image">
          look="tile"
          error={errorForPath(fe, ["background", "type"])}
          label={t("style.group.background")}
          testId="style-bg-type"
          disabled={readOnly}
          options={["none", "color", "image"] as const}
          value={bgType}
          onChange={(v) => {
            if (!v || v === "none") set(["background"], undefined);
            else if (v === "color") set(["background"], { type: "color", ...(bgColor ? { color: bgColor } : {}) });
            else if (imageUrl) set(["background", "type"], "image");
          }}
        />
        {bgType === "color" ? <ColorPicker label={t("style.bg.color")} error={errorForPath(fe, ["background", "color"])} testId="style-bg-color" against={hexOf(textColor)} disabled={readOnly} value={bgColor} onChange={(v) => set(["background", "color"], v)} /> : null}
        {bgType === "image" || bgType === "none" ? (
          <BackgroundImagePicker error={errorForPath(fe, ["background", "imageUrl"])} current={imageUrl} disabled={readOnly} onPick={(url) => set(["background"], { type: "image", imageUrl: url, ...(valueAt(style, ["background", "overlay"]) ? { overlay: valueAt(style, ["background", "overlay"]) } : {}) })} />
        ) : null}
        {bgType === "image" ? (
          <div className="flex flex-col gap-1">
            <span className="text-sm">{t("style.bg.overlay")}</span>
            {errorForPath(fe, ["background", "overlay"]) ? <FieldError id={`${sectionKey}-overlay-err`} message="" /> : null}
            <Slider aria-label={t("style.bg.overlay")} aria-describedby={errorForPath(fe, ["background", "overlay"]) ? `${sectionKey}-overlay-err` : undefined} min={0} max={0.9} step={0.05} key={overlay} defaultValue={overlay} disabled={readOnly} onValueCommitted={(v: number | readonly number[]) => { const n = Array.isArray(v) ? v[0] : v; set(["background", "overlay"], n > 0 ? { color: "#000000", opacity: Math.round(n * 100) / 100 } : undefined); }} />
            <NumberStepper label={t("style.bg.overlay")} value={Math.round(overlay * 100)} min={0} max={90} step={5} unit="%" disabled={readOnly} onCommit={(n) => set(["background", "overlay"], n > 0 ? { color: "#000000", opacity: n / 100 } : undefined)} />
          </div>
        ) : null}
      </Group>

      <Group title={t("style.group.text")}>
        <ColorPicker label={t("style.text.color")} error={errorForPath(fe, ["text", "color"])} testId="style-text-color" against={hexOf(bgColor) ?? (bgType === "none" ? "#ffffff" : undefined)} allowAuto disabled={readOnly} value={valueAt(style, ["text", "color"]) as ColorValue} onChange={(v) => set(["text", "color"], v)} />
        {enumSeg(t("style.text.align"), ["text", "align"], ALIGN_TOKENS, "style-text-align", "align")}
        {enumSeg(t("style.text.size"), ["text", "size"], TEXT_SIZE_TOKENS, "style-text-size", "size")}
      </Group>

      <Group title={t("style.group.spacing")}>
        <div data-testid="style-spacing-box" className="flex flex-col gap-2 rounded-xl border border-dashed bg-[var(--ed-surface-sunken)] p-2.5">
          {enumSeg(t("style.spacing.top"), ["spacing", "top"], SPACING_TOKENS, "style-spacing-top", "spacing")}
          <div aria-hidden="true" className="grid h-9 place-items-center rounded-lg border bg-card text-[11px] font-medium text-muted-foreground shadow-[var(--ed-shadow-1)]">{t("shell.inspector.section")}</div>
          {enumSeg(t("style.spacing.bottom"), ["spacing", "bottom"], SPACING_TOKENS, "style-spacing-bottom", "spacing")}
        </div>
      </Group>

      <Group title={t("style.group.layout")}>
        {enumSeg(t("style.width"), ["width"], WIDTH_TOKENS, "style-width", "width")}
        {enumSeg(t("style.radius"), ["radius"], RADIUS_TOKENS, "style-radius", "radius")}
      </Group>

      <Group title={t("style.group.button")}>
        {enumSeg(t("style.button.variant"), ["button", "variant"], BUTTON_VARIANTS, "style-button-variant", "button")}
        <ColorPicker label={t("style.button.color")} error={errorForPath(fe, ["button", "color"])} testId="style-button-color" disabled={readOnly} value={valueAt(style, ["button", "color"]) as ColorValue} onChange={(v) => set(["button", "color"], v)} />
      </Group>

      <button type="button" disabled={readOnly || !hasStyle} data-testid="style-reset" onClick={() => { for (const k of Object.keys(style).filter((x) => x !== "images")) set([k], undefined); }} className="inline-flex min-h-8 items-center gap-1.5 self-start rounded-md border bg-card px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11">
        <RotateCcw className="size-3.5" aria-hidden="true" />{t("style.reset")}
      </button>
    </div>
  );
}
