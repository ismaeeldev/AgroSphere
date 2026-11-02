"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
  HEADLINE_MAX,
  SUBHEADLINE_MAX,
  BODY_TEXT_MAX,
  rowToFormValues,
  type FieldSpec,
  type PageKey,
  type SectionEditorDTO,
  type SectionFormValues,
  type SectionSpec,
  type VersionDTO,
} from "@/lib/cms/shared";
import { CmsImageSlot } from "./CmsImageSlot";
import { FOCUS_RING, cmsRequest, formatPublished } from "./cms-client";

export interface SectionFormProps {
  pageKey: PageKey;
  spec: SectionSpec;
  section: SectionEditorDTO;
  iconNames: string[];
  /** Bumped by the parent when a Revert replaced the draft, so the form re-initialises from it. */
  onDraftSaved: (draft: VersionDTO) => void;
  onPublished: (live: VersionDTO) => void;
  onReverted: (draft: VersionDTO) => void;
}

function initialValues(spec: SectionSpec, section: SectionEditorDTO): SectionFormValues {
  const source = section.draft ?? section.live ?? section.fallback ?? { headline: "", subheadline: "", body: null, imageUrl: null };
  return rowToFormValues(spec, source);
}

function FieldInput({
  field,
  id,
  value,
  onChange,
  error,
  iconNames,
}: {
  field: FieldSpec;
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  iconNames: string[];
}) {
  const max = field.max ?? 300;
  return (
    <div className={cn("space-y-1.5", field.kind === "textarea" && "sm:col-span-2")}>
      <Label htmlFor={id}>{field.label}</Label>
      {field.kind === "icon" ? (
        <Select value={value || null} onValueChange={(v) => v && onChange(v)} items={iconNames.map((n) => ({ value: n, label: n }))}>
          <SelectTrigger id={id} className={cn("w-full", FOCUS_RING)} aria-invalid={!!error}>
            <SelectValue placeholder="Choose an icon" />
          </SelectTrigger>
          <SelectContent>
            {iconNames.map((n) => (
              <SelectItem key={n} value={n}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : field.kind === "textarea" ? (
        <Textarea id={id} value={value} maxLength={max} rows={3} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className={FOCUS_RING} />
      ) : (
        <Input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className={FOCUS_RING} />
      )}
      {field.hint && !error && <p className="text-xs text-muted-foreground">{field.hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function SectionForm({ pageKey, spec, section, iconNames, onDraftSaved, onPublished, onReverted }: SectionFormProps) {
  const uid = `${pageKey}-${spec.key}`;
  const [values, setValues] = useState<SectionFormValues>(() => initialValues(spec, section));
  const [baseline, setBaseline] = useState(() => JSON.stringify(values));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<null | "save" | "publish" | "preview" | "revert">(null);
  const [uploads, setUploads] = useState(0);
  const [confirmRevert, setConfirmRevert] = useState<string | null>(null);

  const dirty = JSON.stringify(values) !== baseline;
  const hasDraft = section.draft !== null;
  const patch = (p: Partial<SectionFormValues>) => setValues((v) => ({ ...v, ...p }));
  const setField = (k: string, v: string) => setValues((s) => ({ ...s, fields: { ...s.fields, [k]: v } }));
  const setItem = (list: string, i: number, k: string, v: string) =>
    setValues((s) => ({ ...s, lists: { ...s.lists, [list]: s.lists[list].map((it, idx) => (idx === i ? { ...it, [k]: v } : it)) } }));

  async function saveDraft() {
    setErrs({});
    setBusy("save");
    const res = await cmsRequest<{ draft: VersionDTO }>("/api/dashboard/settings/content/section", "PUT", {
      pageKey,
      sectionKey: spec.key,
      ...values,
    });
    setBusy(null);
    if (!res.ok) {
      if (res.error.fields) setErrs(res.error.fields);
      toast.error(res.error.fields ? "Fix the highlighted fields and save again." : res.error.message);
      return;
    }
    setBaseline(JSON.stringify(values));
    onDraftSaved(res.data.draft);
    toast.success("Draft saved. It is not live until you publish.");
  }

  async function publish() {
    setBusy("publish");
    const res = await cmsRequest<{ live: VersionDTO }>("/api/dashboard/settings/content/publish", "POST", { pageKey, sectionKey: spec.key });
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error.message);
      return;
    }
    onPublished(res.data.live);
    toast.success(`${spec.label} is now live on your storefront.`);
  }

  async function preview() {
    // Open the tab synchronously (popup blockers only allow it inside the click), then point it at the page.
    const tab = window.open("about:blank", "_blank");
    setBusy("preview");
    const res = await cmsRequest<{ url: string }>("/api/dashboard/settings/preview", "POST", { pageKey });
    setBusy(null);
    if (!res.ok) {
      tab?.close();
      toast.error(res.error.message);
      return;
    }
    if (tab) tab.location.href = res.data.url;
    else toast.message("Allow pop-ups to open the preview, or open your storefront in a new tab.");
  }

  async function revert(id: string) {
    setConfirmRevert(null);
    setBusy("revert");
    const res = await cmsRequest<{ draft: VersionDTO }>("/api/dashboard/settings/content/revert", "POST", { pageKey, sectionKey: spec.key, revisionId: id });
    setBusy(null);
    if (!res.ok) {
      toast.error(res.error.message);
      return;
    }
    onReverted(res.data.draft);
    toast.success("Older version copied into a new draft. Preview it, then publish.");
  }

  const history = section.history;
  const requestRevert = (id: string) => (hasDraft || dirty ? setConfirmRevert(id) : void revert(id));
  const disabled = busy !== null || uploads > 0;
  const listsToRender = useMemo(() => spec.lists, [spec.lists]);

  return (
    <div className="max-w-2xl space-y-4 p-3 pt-1">
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-headline`}>{spec.headlineLabel ?? "Headline"}</Label>
        <Input
          id={`${uid}-headline`}
          value={values.headline}
          maxLength={HEADLINE_MAX}
          onChange={(e) => patch({ headline: e.target.value })}
          aria-invalid={!!errs.headline}
          className={FOCUS_RING}
        />
        {errs.headline && <p className="text-xs text-destructive">{errs.headline}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-sub`}>{spec.subheadlineLabel ?? "Subheadline"}</Label>
        <Textarea
          id={`${uid}-sub`}
          rows={2}
          value={values.subheadline}
          maxLength={SUBHEADLINE_MAX}
          onChange={(e) => patch({ subheadline: e.target.value })}
          aria-invalid={!!errs.subheadline}
          className={FOCUS_RING}
        />
        {errs.subheadline && <p className="text-xs text-destructive">{errs.subheadline}</p>}
      </div>

      {spec.bodyMode === "text" && (
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-body`}>Body text</Label>
          <Textarea
            id={`${uid}-body`}
            rows={5}
            value={values.bodyText}
            maxLength={BODY_TEXT_MAX}
            onChange={(e) => patch({ bodyText: e.target.value })}
            aria-invalid={!!errs.bodyText}
            className={FOCUS_RING}
          />
          {errs.bodyText && <p className="text-xs text-destructive">{errs.bodyText}</p>}
        </div>
      )}

      {spec.hasImage && (
        <CmsImageSlot
          label="Image"
          shape="wide"
          value={values.imageUrl}
          onChange={(u) => patch({ imageUrl: u })}
          onBusyChange={(b) => setUploads((n) => Math.max(0, n + (b ? 1 : -1)))}
          error={errs.imageUrl}
        />
      )}

      {spec.bodyMode === "json" && spec.bodyFields.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {spec.bodyFields.map((f) => (
            <FieldInput
              key={f.key}
              field={f}
              id={`${uid}-f-${f.key}`}
              value={values.fields[f.key] ?? ""}
              onChange={(v) => setField(f.key, v)}
              error={errs[`fields.${f.key}`]}
              iconNames={iconNames}
            />
          ))}
        </div>
      )}

      {listsToRender.map((l) => {
        const items = values.lists[l.key] ?? [];
        return (
          <fieldset key={l.key} className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">
              {l.label} <span className="font-normal text-muted-foreground">({items.length}/{l.max})</span>
            </legend>
            {items.length === 0 && <p className="text-xs text-muted-foreground">None yet. This block is hidden on the storefront while the list is empty.</p>}
            {items.map((it, i) => (
              <div key={i} className="space-y-3 rounded-md border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {l.itemLabel} {i + 1}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className={FOCUS_RING}
                    aria-label={`Remove ${l.itemLabel.toLowerCase()} ${i + 1}`}
                    onClick={() => setValues((s) => ({ ...s, lists: { ...s.lists, [l.key]: s.lists[l.key].filter((_, idx) => idx !== i) } }))}
                  >
                    <Trash2 className="size-3" aria-hidden="true" /> Remove
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {l.fields.map((f) => (
                    <FieldInput
                      key={f.key}
                      field={f}
                      id={`${uid}-${l.key}-${i}-${f.key}`}
                      value={it[f.key] ?? ""}
                      onChange={(v) => setItem(l.key, i, f.key, v)}
                      error={errs[`lists.${l.key}.${i}.${f.key}`]}
                      iconNames={iconNames}
                    />
                  ))}
                </div>
              </div>
            ))}
            {errs[`lists.${l.key}`] && <p className="text-xs text-destructive">{errs[`lists.${l.key}`]}</p>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={FOCUS_RING}
              disabled={items.length >= l.max}
              onClick={() =>
                setValues((s) => ({
                  ...s,
                  lists: { ...s.lists, [l.key]: [...(s.lists[l.key] ?? []), Object.fromEntries(l.fields.map((f) => [f.key, ""]))] },
                }))
              }
            >
              <Plus className="size-3.5" aria-hidden="true" /> Add {l.itemLabel.toLowerCase()}
            </Button>
          </fieldset>
        );
      })}

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button type="button" variant="outline" onClick={saveDraft} disabled={disabled || !dirty} className={FOCUS_RING}>
          {busy === "save" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Save Draft
        </Button>
        <Button type="button" variant="outline" onClick={preview} disabled={disabled || !hasDraft} className={FOCUS_RING} title={!hasDraft ? "Save a draft first" : undefined}>
          {busy === "preview" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Preview
        </Button>
        <Button
          type="button"
          variant="default"
          onClick={publish}
          disabled={disabled || !hasDraft || dirty}
          className={FOCUS_RING}
          title={dirty ? "Save your edits as a draft first" : !hasDraft ? "Save a draft first" : undefined}
        >
          {busy === "publish" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
          Publish
        </Button>
        {dirty ? (
          <span className="text-xs text-muted-foreground">Unsaved edits</span>
        ) : hasDraft ? (
          <span className="text-xs text-muted-foreground">Draft saved — not live yet</span>
        ) : null}
      </div>

      <Collapsible className="rounded-lg border">
        <CollapsibleTrigger className={cn("group flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium outline-none", FOCUS_RING)}>
          Version History ({history.length})
          <ChevronDown className="size-4 transition-transform group-data-[panel-open]:rotate-180" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-2 px-3 pb-3">
            {history.length === 0 && <p className="text-xs text-muted-foreground">No earlier published versions yet.</p>}
            {history.map((h) => (
              <div key={h.id} className="border-b py-1.5 last:border-0">
                <div className="flex items-center justify-between">
                  <span className="text-sm">Published {formatPublished(h.publishedAt)}</span>
                  <Button type="button" variant="ghost" size="sm" className={FOCUS_RING} disabled={disabled} onClick={() => requestRevert(h.id)}>
                    {busy === "revert" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                    Revert
                  </Button>
                </div>
                {confirmRevert === h.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-warning/10 p-2 text-xs" role="alert">
                    <span>This replaces your current draft with that version.</span>
                    <Button type="button" size="xs" onClick={() => void revert(h.id)} className={FOCUS_RING}>
                      Replace draft
                    </Button>
                    <Button type="button" size="xs" variant="ghost" onClick={() => setConfirmRevert(null)} className={FOCUS_RING}>
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
