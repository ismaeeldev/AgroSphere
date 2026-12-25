"use client";

import { useId, type ReactNode } from "react";
import { AlignCenter, AlignLeft, AlignRight, Ban, Check, CircleAlert, ImageIcon, Minus, Monitor, Palette, Plus, Smartphone, Tablet } from "lucide-react";
import { t, type StringId } from "@/lib/editor/strings";
import { AA_BODY, AA_LARGE, COLOR_TOKENS, STYLE_HEX_RE, contrastRatio } from "@/lib/cms/style-schema";
import { cn } from "@/lib/utils";

// Small shared controls for the Style / Responsive panels. Tokens only: every colour is a theme token class or a brand-token swatch var.

export const OPT_IDS = {
  none: "style.opt.none", sm: "style.opt.sm", md: "style.opt.md", lg: "style.opt.lg", xl: "style.opt.xl",
  left: "style.opt.left", center: "style.opt.center", right: "style.opt.right",
  narrow: "style.opt.narrow", default: "style.opt.default", wide: "style.opt.wide", full: "style.opt.full",
  solid: "style.opt.solid", outline: "style.opt.outline", ghost: "style.opt.ghost",
  color: "style.bg.color", image: "style.bg.image",
  primary: "style.opt.primary", secondary: "style.opt.secondary", accent: "style.opt.accent", surface: "style.opt.surface", muted: "style.opt.muted",
} as const satisfies Record<string, StringId>;
export const DEVICE_IDS = { desktop: "resp.device.desktop", tablet: "resp.device.tablet", mobile: "resp.device.mobile" } as const satisfies Record<string, StringId>;
export const OVERRIDE_IDS = { tablet: "resp.override.tablet", mobile: "resp.override.mobile" } as const satisfies Record<string, StringId>;

export function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section role="group" aria-labelledby={id} className="flex flex-col gap-3 border-t pt-4">
      <h3 id={id} className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

/** A segmented radio group of enum values. `dot` shows the "differs from Desktop" device marker. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, dot, testId, error, look = "text" }: { look?: SegLook; label: string; value: T | undefined; options: readonly T[]; onChange: (v: T | undefined) => void; disabled?: boolean; dot?: "tablet" | "mobile" | false; testId?: string; error?: string; /** #rrggbb colour this one is read against: shows a contrast chip when both are plain hex. */ against?: string }) {
  const id = useId();
  const errId = `${id}-err`;
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <span id={id} className="flex items-center gap-1.5 text-sm">
        {label}
        {dot ? (
          <span title={t("resp.differs")} className="inline-flex items-center text-warning">
            {dot === "mobile" ? <Smartphone className="size-3.5" aria-hidden="true" /> : <Tablet className="size-3.5" aria-hidden="true" />}
            <span className="sr-only">{t("resp.differs")}</span>
          </span>
        ) : null}
      </span>
      <div role="radiogroup" aria-labelledby={id} aria-invalid={error ? true : undefined} aria-describedby={error ? errId : undefined} className={cn("gap-1", look === "text" ? "flex flex-wrap" : look === "tile" || look === "button" ? "grid grid-cols-3" : "ed-seg flex rounded-lg p-0.5")}>
        {options.map((o, idx) => {
          const on = value === o;
          const name = t(OPT_IDS[o as keyof typeof OPT_IDS]);
          const glyph = look === "text" ? null : <OptionGlyph look={look} option={o} index={idx} total={options.length} />;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={look === "text" ? undefined : name}
              title={name}
              disabled={disabled}
              data-value={o}
              onClick={() => onChange(on ? undefined : o)}
              className={cn(
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11 [@media(pointer:coarse)]:min-h-11",
                look === "text" && cn("min-h-8 rounded-md border px-2.5 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"),
                (look === "tile" || look === "button") && cn("flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-lg border p-1.5 text-[11px]", on ? "border-primary bg-[var(--ed-accent-soft)] text-foreground ring-1 ring-primary" : "bg-card text-muted-foreground hover:border-[var(--ed-accent-line)] hover:text-foreground"),
                look !== "text" && look !== "tile" && look !== "button" && cn("grid min-h-8 flex-1 place-items-center rounded-md text-muted-foreground", on ? "bg-card text-primary-ink shadow-[var(--ed-shadow-1)] ring-1 ring-border" : "hover:text-foreground"),
              )}
            >
              {look === "text" ? name : glyph}
              {look === "tile" || look === "button" ? <span aria-hidden="true">{name}</span> : null}
            </button>
          );
        })}
      </div>
      {error ? <FieldError id={errId} message={error} /> : null}
    </div>
  );
}

/** Live WCAG contrast of two #rrggbb colours: ratio plus a pass / large-only / fail word (never colour alone). */
export function ContrastChip({ fg, bg }: { fg: string; bg: string }) {
  const r = contrastRatio(fg, bg);
  const level = r >= AA_BODY ? "pass" : r >= AA_LARGE ? "large" : "fail";
  const text = t(level === "pass" ? "style.contrast.pass" : level === "large" ? "style.contrast.large" : "style.contrast.fail", { r: r.toFixed(1) });
  return (
    <span data-testid="contrast-chip" data-level={level} role="status" className={cn("inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs", level === "pass" ? "border-emerald-600/40 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300" : level === "large" ? "border-amber-600/40 bg-amber-500/10 text-amber-900 dark:text-amber-300" : "border-destructive/50 bg-destructive/10 text-destructive")}>
      {level === "pass" ? <Check className="size-3" aria-hidden="true" /> : <CircleAlert className="size-3" aria-hidden="true" />}
      {text}
    </span>
  );
}

/** Numeric stepper: minus / readout / plus, clamped and snapped to `step`; the readout is a spinbutton for assistive tech. */
export function NumberStepper({ label, value, min, max, step = 1, unit, onCommit, disabled }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onCommit: (n: number) => void; disabled?: boolean }) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  const go = (d: number) => onCommit(Number(clamp(value + d).toFixed(4)));
  const btn = "inline-flex size-8 items-center justify-center rounded-md border bg-card hover:bg-muted disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary max-md:size-11 [@media(pointer:coarse)]:size-11";
  return (
    <div className="flex items-center gap-1" data-testid="number-stepper">
      <button type="button" className={btn} disabled={disabled || value <= min} aria-label={`${t("stepper.dec")}: ${label}`} onClick={() => go(-step)}><Minus className="size-3.5" aria-hidden="true" /></button>
      <span role="spinbutton" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-disabled={disabled || undefined}
        onKeyDown={(e) => { if (disabled) return; if (e.key === "ArrowUp" || e.key === "ArrowRight") { e.preventDefault(); go(step); } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") { e.preventDefault(); go(-step); } else if (e.key === "Home") { e.preventDefault(); onCommit(min); } else if (e.key === "End") { e.preventDefault(); onCommit(max); } }}
        className="min-w-12 rounded-md border bg-background px-2 py-1 text-center text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{value}{unit ?? ""}</span>
      <button type="button" className={btn} disabled={disabled || value >= max} aria-label={`${t("stepper.inc")}: ${label}`} onClick={() => go(step)}><Plus className="size-3.5" aria-hidden="true" /></button>
    </div>
  );
}

/** A server refusal shown on the control it belongs to (referenced by the control's aria-describedby). */
export function FieldError({ id, message }: { id: string; message: string }) {
  return <span id={id} role="alert" data-testid="style-field-error" data-message={message} className="flex items-start gap-1 text-xs text-destructive"><CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{t("style.error.field")}</span>;
}

export type SegLook = "text" | "align" | "size" | "spacing" | "width" | "radius" | "button" | "tile";
const WIDTH_PCT: Record<string, number> = { narrow: 45, default: 65, wide: 85, full: 100 };
const LEVEL: Record<string, number> = { none: 0, sm: 1, md: 2, lg: 3, xl: 4 };
/** Small inline glyphs for the visual option groups: decoration only (the radio carries the aria-label). currentColor, so they follow the theme. */
function OptionGlyph({ look, option, index, total }: { look: SegLook; option: string; index: number; total: number }) {
  if (look === "align") { const I = option === "left" ? AlignLeft : option === "right" ? AlignRight : AlignCenter; return <I className="size-4" aria-hidden="true" />; }
  if (look === "size") return <span aria-hidden="true" className="font-semibold leading-none" style={{ fontSize: 10 + index * 2.5 }}>Aa</span>;
  if (look === "spacing") { const l = LEVEL[option] ?? index; return <span aria-hidden="true" className="flex h-5 w-5 items-end justify-center"><span className="w-4 rounded-[1px] bg-current" style={{ height: l === 0 ? 1 : 2 + l * 3, opacity: l === 0 ? 0.5 : 1 }} /></span>; }
  if (look === "width") return <span aria-hidden="true" className="flex h-5 w-8 items-center justify-center"><span className="h-2 rounded-[2px] bg-current" style={{ width: `${WIDTH_PCT[option] ?? 60}%` }} /></span>;
  if (look === "radius") { const l = LEVEL[option] ?? index; return <span aria-hidden="true" className="size-5 border-s-2 border-t-2 border-current" style={{ borderStartStartRadius: l === 0 ? 0 : 3 + l * 3 }} />; }
  if (look === "button") return <span aria-hidden="true" className={cn("h-4 w-10 rounded-md", option === "solid" ? "bg-primary" : option === "outline" ? "border-2 border-primary" : "bg-muted ring-1 ring-inset ring-border/0")} />;
  if (look === "tile") {
    return option === "none"
      ? <span aria-hidden="true" className="grid h-7 w-full place-items-center rounded-md border border-dashed bg-card"><Ban className="size-3.5" /></span>
      : option === "color"
        ? <span aria-hidden="true" className="grid h-7 w-full place-items-center rounded-md bg-[color-mix(in_oklab,var(--primary)_75%,var(--card))] text-primary-foreground"><Palette className="size-3.5" /></span>
        : <span aria-hidden="true" className="grid h-7 w-full place-items-center rounded-md bg-gradient-to-br from-[color-mix(in_oklab,var(--primary)_40%,var(--muted))] to-[color-mix(in_oklab,var(--accent)_60%,var(--muted))] text-foreground/70"><ImageIcon className="size-3.5" /></span>;
  }
  void total;
  return null;
}

export type ColorValue = string | { token: (typeof COLOR_TOKENS)[number] } | "auto" | undefined;
const TOKEN_SWATCH: Record<(typeof COLOR_TOKENS)[number], string> = { primary: "bg-primary", secondary: "bg-secondary", accent: "bg-accent", surface: "bg-card", muted: "bg-muted" };

/** Brand-token swatches + a hex field. `allowAuto` adds the "Automatic" choice (text colour only). */
export function ColorPicker({ label, value, onChange, allowAuto, disabled, testId, error, against }: { label: string; value: ColorValue; onChange: (v: ColorValue) => void; allowAuto?: boolean; disabled?: boolean; testId?: string; error?: string; /** #rrggbb colour this one is read against: a contrast chip shows when both are plain hex. */ against?: string }) {
  const id = useId();
  const errId = `${id}-err`;
  const hexValue = typeof value === "string" && value !== "auto" ? value : "";
  const sel = (on: boolean) => cn("relative grid size-8 place-items-center rounded-full border max-md:size-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary", on ? "border-transparent ring-2 ring-primary ring-offset-2 ring-offset-card" : "border-border shadow-[var(--ed-shadow-1)]");
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <span id={id} className="text-sm">{label}</span>
      <div role="radiogroup" aria-labelledby={id} aria-invalid={error ? true : undefined} aria-describedby={error ? errId : undefined} className="flex flex-wrap items-center gap-1.5">
        <button type="button" role="radio" aria-checked={value === undefined} disabled={disabled} onClick={() => onChange(undefined)} className={cn("min-h-8 rounded-md border px-2 text-xs max-md:min-h-11", value === undefined ? "border-primary bg-muted" : "bg-card")}>{t("style.color.clear")}</button>
        {allowAuto ? (
          <button type="button" role="radio" aria-checked={value === "auto"} disabled={disabled} onClick={() => onChange("auto")} className={cn("min-h-8 rounded-md border px-2 text-xs max-md:min-h-11", value === "auto" ? "border-primary bg-muted" : "bg-card")}>{t("style.color.auto")}</button>
        ) : null}
        {COLOR_TOKENS.map((tok) => {
          const on = typeof value === "object" && value !== null && value.token === tok;
          return (
            <button key={tok} type="button" role="radio" aria-checked={on} aria-label={t(OPT_IDS[tok])} title={t(OPT_IDS[tok])} disabled={disabled} data-token={tok} onClick={() => onChange({ token: tok })} className={cn(sel(on), TOKEN_SWATCH[tok])}>{on ? <Check className="size-3.5 text-white mix-blend-difference" aria-hidden="true" /> : null}</button>
          );
        })}
      </div>
      <HexInput label={t("style.color.custom")} value={hexValue} onCommit={(h) => onChange(h)} disabled={disabled} />
      {hexValue && against && STYLE_HEX_RE.test(hexValue) && STYLE_HEX_RE.test(against) ? <ContrastChip fg={hexValue} bg={against} /> : null}
      {error ? <FieldError id={errId} message={error} /> : null}
    </div>
  );
}

function HexInput({ label, value, onCommit, disabled }: { label: string; value: string; onCommit: (hex: string) => void; disabled?: boolean }) {
  const id = useId();
  const errId = `${id}-err`;
  const bad = value !== "" && !STYLE_HEX_RE.test(value);
  return (
    <div className="flex flex-col gap-0.5">
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="relative">
      <span aria-hidden="true" className="pointer-events-none absolute start-2 top-1/2 size-4 -translate-y-1/2 rounded-[4px] border bg-[linear-gradient(135deg,transparent_45%,var(--border)_45%_55%,transparent_55%)]" style={value && !bad ? { backgroundColor: value, backgroundImage: "none" } : undefined} />
      <input
        id={id}
        key={value}
        defaultValue={value}
        disabled={disabled}
        spellCheck={false}
        maxLength={7}
        placeholder={t("style.color.hex")}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? errId : undefined}
        onBlur={(e) => {
          const v = e.currentTarget.value.trim();
          if (STYLE_HEX_RE.test(v)) onCommit(v.toLowerCase());
          else e.currentTarget.setAttribute("aria-invalid", "true");
        }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className="h-8 w-full rounded-md border bg-card ps-8 pe-2 font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-[invalid=true]:border-destructive max-md:h-11"
      />
      </div>
      {bad ? <span id={errId} className="flex items-center gap-1 text-xs text-destructive"><CircleAlert className="size-3.5" aria-hidden="true" />{t("style.color.invalid")}</span> : null}
    </div>
  );
}

export const DEVICE_ICON = { desktop: Monitor, tablet: Tablet, mobile: Smartphone } as const;
