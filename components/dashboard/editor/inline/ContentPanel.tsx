"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Bold, Italic, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t } from "@/lib/editor/strings";
import { contentFieldsFor, linkFieldFor, type ContentField } from "@/lib/editor/inline-fields";
import { counterState, sanitizeText, truncateCp } from "@/lib/cms/editor-inline-text";
import { parseLinkValue } from "@/lib/cms/link-refs";
import { parseNavLink } from "@/lib/cms/nav-model";
import { insertLink, toggleFormat, type MdEdit } from "@/lib/cms/editor-inline-markdown";
import type { PageKey } from "@/lib/cms/shared";
import { useEditorStore } from "@/stores/editorStore";
import { useInlineStore } from "./inlineStore";
import { LinkPicker } from "./LinkPicker";
import { commitField } from "./commitField";

// Module 17.4 / 17.16 section 8.2: the inspector "Text and links" panel IS the accessible text editor: one labelled input per field (same order and
// labels as the form editor), a live character message (copy #19), the server's error text, and the link picker for link fields.
// Typing is sanitised by the same pure pipeline the canvas uses; each change is a set-field command (history coalesces typing, autosave follows).

function Count({ value, max, id }: { value: string; max: number; id: string }) {
  const c = counterState(value, max);
  return (
    <p id={id} aria-live="off" className={`text-right text-xs tabular-nums ${c.level === "ok" ? "text-muted-foreground" : "font-medium text-warning-ink"}`}>
      {c.level === "limit" ? t("inline.limit") : c.level === "near" ? t("inline.left", { n: c.left }) : `${c.used} / ${max}`}
    </p>
  );
}

const cpOk = (s: string, max: number) => [...s].length < max;

function serverError(errors: Record<string, string>, sectionKey: string, name: string): string | null {
  const tail = name.startsWith("list:") ? null : `fields.${name}`;
  for (const [k, v] of Object.entries(errors)) {
    if (k.startsWith(`sections.${sectionKey}.`) && (k.endsWith(`.${tail}`) || (name === "headline" && k.endsWith(".headline")) || (name === "subheadline" && k.endsWith(".subheadline")) || (name === "body" && k.endsWith(".bodyText")))) return v;
  }
  return null;
}

function TextRow({ sectionKey, f, value, readOnly, error, selected }: { sectionKey: string; f: ContentField; value: string; readOnly: boolean; error: string | null; selected: boolean }) {
  const announce = useEditorStore((s) => s.announce);
  const live = useInlineStore((s) => (s.editing && s.editing.sectionKey === sectionKey && s.editing.field === f.name ? s.editing.value : null));
  const [draft, setDraft] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const linkSel = useRef({ start: 0, end: 0 });
  const composing = useRef(false);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const uid = useId();
  const shown = draft ?? live ?? value;
  const rules = { multiline: f.kind === "textarea", max: f.max };
  const push = (raw: string, el: HTMLInputElement | HTMLTextAreaElement) => {
    const start = el.selectionStart ?? raw.length;
    const clean = truncateCp(sanitizeText(raw, rules), f.max);
    setDraft(clean);
    commitField(sectionKey, f.name, clean);
    if (clean !== raw) requestAnimationFrame(() => el.setSelectionRange(Math.min(start, clean.length), Math.min(start, clean.length)));
  };
  // Markdown toolbar: syntax is inserted around the textarea selection in the plain-text value (never HTML), then the selection is restored
  const applyMd = (r: MdEdit | null, refused: "md.refused" | "md.tooLong" | "md.badLink" = "md.refused") => {
    const el = ref.current;
    if (!r) return void announce(t(refused));
    const clean = truncateCp(sanitizeText(r.value, rules), f.max);
    setDraft(clean);
    commitField(sectionKey, f.name, clean);
    announce(t("md.applied"));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(r.start, r.end); });
  };
  const sel = () => ({ start: ref.current?.selectionStart ?? shown.length, end: ref.current?.selectionEnd ?? shown.length });
  const format = (fmt: "bold" | "italic") => { const s = sel(); applyMd(toggleFormat(shown, s.start, s.end, fmt, f.max), cpOk(shown, f.max) ? "md.refused" : "md.tooLong"); };
  const openLink = () => { linkSel.current = sel(); setLinkOpen((o) => !o); };
  const applyLink = (stored: string) => {
    const href = parseLinkValue(stored)?.href ?? "";
    setLinkOpen(false);
    applyMd(insertLink(shown, linkSel.current.start, linkSel.current.end, href, f.max), "md.badLink");
  };
  const mdRequest = useInlineStore((s) => (s.mdLinkRequest && s.mdLinkRequest.sectionKey === sectionKey && s.mdLinkRequest.field === f.name ? s.mdLinkRequest : null));
  useEffect(() => {
    if (!mdRequest) return;
    linkSel.current = { start: Number.MAX_SAFE_INTEGER, end: Number.MAX_SAFE_INTEGER }; // inserted where the page edit left off: the end of the text
    setLinkOpen(true); // eslint-disable-line react-hooks/set-state-in-effect -- consumes a one-shot request from the inline store
    useInlineStore.getState().clearMdLinkRequest();
  }, [mdRequest]);
  useEffect(() => { if (selected) ref.current?.scrollIntoView?.({ block: "nearest" }); }, [selected]);
  const common = {
    id: uid,
    ref,
    value: shown,
    disabled: readOnly,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": `${uid}-count${error ? ` ${uid}-err` : ""}`,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (composing.current) return void setDraft(e.target.value);
      push(e.target.value, e.target);
    },
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: (e: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => { composing.current = false; push((e.target as HTMLInputElement).value, e.target as HTMLInputElement); },
    onBlur: () => setDraft(null),
    className: `w-full rounded-md border bg-background px-2 py-1.5 text-sm ${error ? "border-destructive" : ""} ${FOCUS_RING}`,
  };
  return (
    <div className="flex flex-col gap-1" data-testid={`content-${f.name}`}>
      <label htmlFor={uid} className="text-xs font-medium">{f.label}</label>
      {f.markdown && !readOnly ? (
        <div role="toolbar" aria-label={t("md.toolbar")} className="flex gap-1" data-testid="md-toolbar">
          <Button type="button" variant="outline" size="sm" aria-label={t("md.bold")} title={t("md.bold")} onMouseDown={(e) => e.preventDefault()} onClick={() => format("bold")} className={FOCUS_RING}><Bold aria-hidden="true" />{t("md.bold")}</Button>
          <Button type="button" variant="outline" size="sm" aria-label={t("md.italic")} title={t("md.italic")} onMouseDown={(e) => e.preventDefault()} onClick={() => format("italic")} className={FOCUS_RING}><Italic aria-hidden="true" />{t("md.italic")}</Button>
          <Button type="button" variant="outline" size="sm" aria-label={t("md.link")} title={t("md.link")} aria-expanded={linkOpen} onMouseDown={(e) => e.preventDefault()} onClick={openLink} className={FOCUS_RING}><Link2 aria-hidden="true" />{t("md.link")}</Button>
        </div>
      ) : null}
      {linkOpen ? <LinkPicker value="" onApply={applyLink} markdown autoFocus /> : null}
      {f.kind === "textarea" ? <textarea {...common} rows={3} /> : <input {...common} type="text" autoComplete="off" />}
      <Count id={`${uid}-count`} value={shown} max={f.max} />
      {f.hint ? <p className="text-xs text-muted-foreground">{f.hint}</p> : null}
      {error ? <p id={`${uid}-err`} role="alert" className="text-xs font-medium text-destructive">{error}</p> : null}
    </div>
  );
}

function LinkRow({ sectionKey, f, value, readOnly, error, open, onOpen }: { sectionKey: string; f: ContentField; value: string; readOnly: boolean; error: string | null; open: boolean; onOpen: (v: boolean) => void }) {
  const dispatch = useEditorStore((s) => s.dispatch);
  const announce = useEditorStore((s) => s.announce);
  const parsed = value ? (f.nav ? parseNavLink(value) : parseLinkValue(value)) : null;
  const bad = !!value && !parsed;
  const set = (v: string) => {
    if (dispatch({ type: "set-field", key: sectionKey, field: f.name, value: v })) announce(t(v ? "live.linkSet" : "live.linkCleared"));
    onOpen(false);
  };
  return (
    <div className="flex flex-col gap-1" data-testid={`content-${f.name}`}>
      <span className="text-xs font-medium">{f.label}</span>
      <p className="break-all text-sm" data-testid={`link-current-${f.name}`}>{value ? t("link.current", { value }) : t("link.none")}</p>
      {bad || error ? <p role="alert" className="text-xs font-medium text-destructive">{error ?? t("link.error")}</p> : null}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={readOnly} aria-expanded={open} onClick={() => onOpen(!open)} className={FOCUS_RING}>{t("link.title")}</Button>
        {value ? <Button type="button" variant="ghost" size="sm" disabled={readOnly} onClick={() => set("")} className={FOCUS_RING}>{t("link.clear")}</Button> : null}
      </div>
      {open ? <LinkPicker value={value} onApply={set} disabled={readOnly} autoFocus nav={f.nav} /> : null}
    </div>
  );
}

export function ContentPanel({ sectionKey }: { sectionKey: string }) {
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const docFields = useEditorStore((s) => s.doc.fields[sectionKey]);
  const field = useEditorStore((s) => s.field);
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const errors = useEditorStore((s) => s.saveErrors);
  const request = useInlineStore((s) => s.linkRequest);
  const [openLink, setOpenLink] = useState<string | null>(null);
  const fields = contentFieldsFor(pageKey, sectionKey, docFields);
  const wanted = linkFieldFor(pageKey, sectionKey, field);
  useEffect(() => {
    if (request && request.sectionKey === sectionKey) {
      setOpenLink(request.field); // eslint-disable-line react-hooks/set-state-in-effect -- consumes a one-shot request from the inline store
      useInlineStore.getState().clearLinkRequest();
    }
  }, [request, sectionKey]);
  if (!fields.length) return <p className="text-xs text-muted-foreground">{t("content.none")}</p>;
  return (
    <section aria-label={t("content.title")} className="flex flex-col gap-3" data-testid="content-panel">
      <h3 className="text-sm font-medium">{t("content.title")}</h3>
      {fields.map((f, i) => {
        const group = i > 0 ? fields[i - 1].group : undefined;
        const heading = f.group && f.group !== group ? <h4 key={`g-${f.group}`} className="mt-1 text-xs font-semibold text-muted-foreground">{f.group}</h4> : null;
        const value = docFields?.[f.name] ?? "";
        const error = serverError(errors, sectionKey, f.name);
        return (
          <div key={f.name} className="flex flex-col gap-3">
            {heading}
            {f.kind === "link" ? (
              <LinkRow sectionKey={sectionKey} f={f} value={value} readOnly={readOnly} error={error} open={openLink === f.name} onOpen={(o) => setOpenLink(o ? f.name : null)} />
            ) : (
              <TextRow sectionKey={sectionKey} f={f} value={value} readOnly={readOnly} error={error} selected={field === f.name || wanted === f.name} />
            )}
          </div>
        );
      })}
    </section>
  );
}
