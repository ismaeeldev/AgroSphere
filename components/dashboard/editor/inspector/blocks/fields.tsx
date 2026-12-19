"use client";

import { useId } from "react";
import { CircleAlert } from "lucide-react";
import { CharCount } from "@/components/dashboard/forms/CharCount";
import { Input } from "@/components/ui/input";
import { isValidLinkValue } from "@/lib/cms/link-refs"; // typed references (page:/product:/category:/tel:/wa:/mailto:) AND the legacy web kinds
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { t, type StringId } from "@/lib/editor/strings";
import { tidyVariant, variantLabelId } from "@/lib/editor/variant-labels";
import { useEditorStore } from "@/stores/editorStore";

// 17.12 shared pieces of the block forms: every control is a labelled input that dispatches a set-field command (so Undo, autosave and the save status work),
// shows the server's per-field refusal (`sections.<key>.<field>`) tied to the control with aria-describedby, and keeps a 44px touch target on small screens.
const INPUT_CLS = "min-h-9 max-md:min-h-11 w-full rounded-lg border bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-[invalid=true]:border-destructive disabled:opacity-50";

/** The owner-facing name of a layout variant ("3 columns", "Image on the right"), never the raw id. */
export function variantLabel(variant: string): string {
  const id = variantLabelId(variant);
  return id ? t(id) : tidyVariant(variant);
}

export function useBlockField(sectionKey: string, field: string) {
  const value = useEditorStore((s) => s.doc.fields[sectionKey]?.[field] ?? "");
  const serverError = useEditorStore((s) => s.saveErrors[`sections.${sectionKey}.${field}`]);
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const dispatch = useEditorStore((s) => s.dispatch);
  return { value, serverError, readOnly, set: (v: string) => dispatch({ type: "set-field", key: sectionKey, field, value: v, coalesceKey: `field:${sectionKey}.${field}` }) };
}

function Err({ id, message }: { id: string; message: string }) {
  return <p id={id} role="alert" className="flex items-start gap-1 text-xs text-destructive" data-testid="block-field-error"><CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{message}</p>;
}

export function TextInputField({ sectionKey, field, labelId, max, link, testId }: { sectionKey: string; field: string; labelId: StringId; max: number; link?: boolean; testId?: string }) {
  const id = useId();
  const { value, serverError, readOnly, set } = useBlockField(sectionKey, field);
  const invalid = link && value !== "" && !isValidLinkValue(value);
  const error = invalid ? t("blk.link.invalid") : serverError;
  const descr = [link ? `${id}-hint` : "", `${id}-count`, error ? `${id}-err` : ""].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">{t(labelId)}</label>
      <Input id={id} data-testid={testId} value={value} maxLength={max} disabled={readOnly} inputMode={link ? "url" : undefined} autoComplete="off" spellCheck={!link} aria-invalid={error ? true : undefined} aria-describedby={descr} className={INPUT_CLS} onChange={(e) => set(e.target.value)} />
      {link ? <p id={`${id}-hint`} className="text-xs text-muted-foreground">{t("blk.link.hint")}</p> : null}
      <CharCount id={`${id}-count`} value={value} max={max} />
      {error ? <Err id={`${id}-err`} message={error} /> : null}
    </div>
  );
}

export function TextAreaField({ sectionKey, field, labelId, max, helpId, rows = 8, testId }: { sectionKey: string; field: string; labelId: StringId; max: number; helpId?: StringId; rows?: number; testId?: string }) {
  const id = useId();
  const { value, serverError, readOnly, set } = useBlockField(sectionKey, field);
  const descr = [helpId ? `${id}-help` : "", `${id}-count`, serverError ? `${id}-err` : ""].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">{t(labelId)}</label>
      <textarea id={id} data-testid={testId} value={value} rows={rows} maxLength={max} disabled={readOnly} aria-invalid={serverError ? true : undefined} aria-describedby={descr} className={`${INPUT_CLS} py-2`} onChange={(e) => set(e.target.value)} />
      {helpId ? <p id={`${id}-help`} className="text-xs text-muted-foreground" data-testid="markdown-help">{t(helpId)}</p> : null}
      <CharCount id={`${id}-count`} value={value} max={max} />
      {serverError ? <Err id={`${id}-err`} message={serverError} /> : null}
    </div>
  );
}

/** Layout radiogroup built from the registry definition's `variants`; nothing chosen = the first (default) layout. */
export function VariantField({ sectionKey, blockType }: { sectionKey: string; blockType: string }) {
  const id = useId();
  const variants = getBlockDefinition(blockType)?.variants ?? [];
  const { value, serverError, readOnly, set } = useBlockField(sectionKey, "variant");
  if (variants.length === 0) return null;
  const current = value || variants[0];
  return (
    <div className="flex flex-col gap-1" data-testid="block-variant">
      <span id={id} className="text-sm">{t("blk.variant")}</span>
      <div role="radiogroup" aria-labelledby={id} aria-describedby={serverError ? `${id}-err` : undefined} aria-invalid={serverError ? true : undefined} className="flex flex-wrap gap-1">
        {variants.map((o) => {
          const on = current === o;
          return (
            <button key={o} type="button" role="radio" aria-checked={on} disabled={readOnly} data-value={o} onClick={() => set(o === variants[0] ? "" : o)} className={`min-h-8 rounded-md border px-2.5 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11 ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>
              {variantLabel(o)}
            </button>
          );
        })}
      </div>
      {serverError ? <Err id={`${id}-err`} message={serverError} /> : null}
    </div>
  );
}
