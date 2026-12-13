"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { FieldError } from "@/components/dashboard/forms/FormCards";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { CharCount } from "@/components/dashboard/forms/CharCount";
import { toast } from "@/lib/toast";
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
  IMAGE_ALT_MAX,
  rowToFormValues,
  type FieldSpec,
  type PageKey,
  type SectionEditorDTO,
  type SectionFormValues,
  type SectionSpec,
  type VersionDTO,
} from "@/lib/cms/shared";
import { CmsImageSlot } from "./CmsImageSlot";
import { FOCUS_RING, cmsRequest, formatPublished, isStaleError } from "./cms-client";
import { StaleEditBanner } from "@/components/dashboard/forms/StaleEditBanner";

export interface SectionFormProps {
  pageKey: PageKey;
  spec: SectionSpec;
  section: SectionEditorDTO;
  iconNames: string[];
  /** Bumped by the parent when a Revert replaced the draft, so the form re-initialises from it. */
  onDraftSaved: (draft: VersionDTO) => void;
  /** Reports typed-but-unsaved edits to the page editor (page-switch guard). */
  onDirtyChange?: (dirty: boolean) => void;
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
  onBusyChange,
}: {
  field: FieldSpec;
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  iconNames: string[];
  onBusyChange?: (busy: boolean) => void;
}) {
  const max = field.max ?? 300;
  if (field.kind === "image") {
    return (
      <div className="sm:col-span-2">
        <CmsImageSlot label={field.label} shape="square" value={value || null} onChange={(u) => onChange(u ?? "")} onBusyChange={onBusyChange} error={error} hint={field.hint} />
      </div>
    );
  }
  return (
    <div className={cn("space-y-1.5", field.kind === "textarea" && "sm:col-span-2")}>
      <Label htmlFor={id}>{field.label}</Label>
      {field.kind === "icon" ? (
        <Select value={value || null} onValueChange={(v) => v && onChange(v)} items={iconNames.map((n) => ({ value: n, label: n }))}>
          <SelectTrigger id={id} className={cn("w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)} aria-invalid={!!error}>
            <SelectValue placeholder="Choose an icon" />
          </SelectTrigger>
          <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
            {iconNames.map((n) => (
              <SelectItem key={n} value={n}>
                {n}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : field.kind === "textarea" ? (
        <Textarea id={id} value={value} maxLength={max} rows={3} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} className={FOCUS_RING} />
      ) : (
        <Input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} className={FOCUS_RING} />
      )}
      {field.kind !== "icon" && max ? <CharCount value={value} max={max} /> : null}
      {field.hint && !error && <p className="text-xs text-muted-foreground">{field.hint}</p>}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

export function SectionForm({ pageKey, spec, section, iconNames, onDraftSaved, onDirtyChange, onPublished, onReverted }: SectionFormProps) {
  const uid = `${pageKey}-${spec.key}`;
  const [values, setValues] = useState<SectionFormValues>(() => initialValues(spec, section));
  const [baseline, setBaseline] = useState(() => JSON.stringify(values));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<null | "save" | "publish" | "preview" | "revert">(null);
  const [uploads, setUploads] = useState(0);
  const [confirmRevert, setConfirmRevert] = useState<string | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [stale, setStale] = useState(false);

  const dirty = JSON.stringify(values) !== baseline;
  const hasDraft = section.draft !== null;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  const patch = (p: Partial<SectionFormValues>) => setValues((v) => ({ ...v, ...p }));
  const setField = (k: string, v: string) => setValues((s) => ({ ...s, fields: { ...s.fields, [k]: v } }));
  const setItem = (list: string, i: number, k: string, v: string) =>
    setValues((s) => ({ ...s, lists: { ...s.lists, [list]: s.lists[list].map((it, idx) => (idx === i ? { ...it, [k]: v } : it)) } }));

  async function saveDraft(overwrite = false) {
    setErrs({});
    setBusy("save");
    const res = await cmsRequest<{ draft: VersionDTO }>("/api/dashboard/settings/content/section", "PUT", {
      pageKey,
      sectionKey: spec.key,
      ...values,
      // The draft version this form was loaded from; the server refuses (409) when someone else saved the draft since.
      ...(overwrite ? {} : { expectedVersion: section.draft?.updatedAt ?? "none" }),
    });
    setBusy(null);
    if (!res.ok && isStaleError(res.error)) {
      setStale(true);
      return;
    }
    if (!res.ok) {
      if (res.error.fields) setErrs(res.error.fields);
      toast.error(res.error.fields ? "Fix the highlighted fields and save again." : res.error.message);
      return;
    }
    setStale(false);
    setBaseline(JSON.stringify(values));
    onDraftSaved(res.data.draft);
    toast.success("Draft saved. It is not live until you publish.");
  }

  // Loads the template copy into the form (nothing is saved until Save Draft), so a store can start over from the defaults.
  const defaultValues = section.fallback ? rowToFormValues(spec, section.fallback) : null;
  const isDefault = !!defaultValues && JSON.stringify(defaultValues) === JSON.stringify(values);
  function resetToDefault() {
    if (!defaultValues) return;
    setValues(defaultValues);
    setErrs({});
    toast.message("Default copy loaded. Save the draft to keep it.");
  }

  async function publish() {
    setConfirmPublish(false);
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
    <div className="max-w-2xl space-y-4 p-4 pt-3 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150">
      <UnsavedChangesGuard dirty={dirty && busy === null} />
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-headline`}>{spec.headlineLabel ?? "Headline"}</Label>
        <Input
          id={`${uid}-headline`}
          value={values.headline}
          maxLength={HEADLINE_MAX}
          onChange={(e) => patch({ headline: e.target.value })}
          aria-invalid={!!errs.headline} aria-describedby={errs.headline ? `${uid}-headline-error` : undefined}
          className={FOCUS_RING}
        />
        <CharCount value={values.headline} max={HEADLINE_MAX} />
        <FieldError id={`${uid}-headline-error`} message={errs.headline} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-sub`}>{spec.subheadlineLabel ?? "Subheadline"}</Label>
        <Textarea
          id={`${uid}-sub`}
          rows={2}
          value={values.subheadline}
          maxLength={SUBHEADLINE_MAX}
          onChange={(e) => patch({ subheadline: e.target.value })}
          aria-invalid={!!errs.subheadline} aria-describedby={errs.subheadline ? `${uid}-sub-error` : undefined}
          className={FOCUS_RING}
        />
        <FieldError id={`${uid}-sub-error`} message={errs.subheadline} />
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
            aria-invalid={!!errs.bodyText} aria-describedby={errs.bodyText ? `${uid}-body-error` : undefined}
            className={FOCUS_RING}
          />
          <CharCount value={values.bodyText} max={BODY_TEXT_MAX} />
          <FieldError id={`${uid}-body-error`} message={errs.bodyText} />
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
      {spec.hasImage && values.imageUrl && (
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-alt`}>Image description (for screen readers and search)</Label>
          <Input
            id={`${uid}-alt`}
            value={values.imageAlt}
            maxLength={IMAGE_ALT_MAX}
            placeholder="e.g. Farmer spraying a maize field at sunrise"
            onChange={(e) => patch({ imageAlt: e.target.value })}
            aria-invalid={!!errs.imageAlt}
            aria-describedby={errs.imageAlt ? `${uid}-alt-error` : `${uid}-alt-hint`}
            className={FOCUS_RING}
          />
          <CharCount value={values.imageAlt} max={IMAGE_ALT_MAX} />
          {errs.imageAlt ? <FieldError id={`${uid}-alt-error`} message={errs.imageAlt} /> : <p id={`${uid}-alt-hint`} className="text-xs text-muted-foreground">Describe what the picture shows. Leave empty if it is purely decorative.</p>}
        </div>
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
          <fieldset key={l.key} className="space-y-3.5 rounded-xl border border-border/80 bg-muted/15 p-4 shadow-2xs">
            <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-foreground">
              {l.label} <span className="font-mono font-normal text-muted-foreground">({items.length}/{l.max})</span>
            </legend>
            {items.length === 0 && <p className="text-xs text-muted-foreground">None yet. This block is hidden on the storefront while the list is empty.</p>}
            {items.map((it, i) => (
              <div key={i} className="space-y-3 rounded-xl border border-border/70 bg-card p-3.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                    {l.itemLabel} {i + 1}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className={cn("rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-destructive/10 hover:text-destructive motion-reduce:transition-none", FOCUS_RING)}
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
                      onBusyChange={(b) => setUploads((n) => Math.max(0, n + (b ? 1 : -1)))}
                    />
                  ))}
                </div>
              </div>
            ))}
            <FieldError id={`${uid}-${l.key}-error`} message={errs[`lists.${l.key}`]} />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn("rounded-lg border-border/80 bg-background text-xs font-semibold shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}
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

      {stale && <StaleEditBanner message="Someone else saved this section while you were editing. Reload to see their version, or save yours to replace it." onReload={() => window.location.reload()} onOverwrite={() => void saveDraft(true)} busy={busy !== null} />}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-border/60 pt-4">
        <Button type="button" variant="outline" onClick={() => void saveDraft()} loading={busy === "save"} disabled={disabled || !dirty} className={cn("rounded-xl border-border/80 shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}>
          Save Draft
        </Button>
        <Button type="button" variant="outline" onClick={preview} loading={busy === "preview"} disabled={disabled || !hasDraft || dirty} title={dirty ? "Save your edits as a draft first: Preview shows saved drafts, not what is typed." : !hasDraft ? "Save a draft first" : undefined} className={cn("rounded-xl border-border/80 shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}>
          Preview
        </Button>
        <Button
          type="button"
          variant="default"
          onClick={() => setConfirmPublish(true)}
          loading={busy === "publish"} disabled={disabled || !hasDraft || dirty}
          className={cn("rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
          title={dirty ? "Save your edits as a draft first" : !hasDraft ? "Save a draft first" : undefined}
        >
          Publish
        </Button>
        {defaultValues && (
          <Button type="button" variant="ghost" onClick={resetToDefault} disabled={disabled || isDefault} className={cn("rounded-xl", FOCUS_RING)}>
            Reset to default copy
          </Button>
        )}
        {dirty ? (
          <span role="status" aria-live="polite" className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 font-mono text-xs font-medium text-muted-foreground">Unsaved edits</span>
        ) : hasDraft ? (
          <span role="status" aria-live="polite" className="rounded-full border border-warning/30 bg-warning/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-warning-ink">Draft saved · not live yet</span>
        ) : null}
      </div>

      {confirmPublish && (
        <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-xs font-medium text-foreground shadow-2xs backdrop-blur-xs" role="alert">
          <span>Publish {spec.label}? This replaces the live version on your storefront.</span>
          <Button type="button" size="xs" onClick={() => void publish()} disabled={disabled} className={cn("rounded-lg active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}>
            Publish now
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={() => setConfirmPublish(false)} className={cn("rounded-lg active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}>
            Cancel
          </Button>
        </div>
      )}

      <Collapsible className="overflow-hidden rounded-xl border border-border/80 bg-muted/15 shadow-2xs">
        <CollapsibleTrigger className={cn("group flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground motion-reduce:transition-none", FOCUS_RING)}>
          Version History ({history.length})
          <ChevronDown className="size-4 transition-transform duration-150 group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-2 border-t border-border/60 px-3.5 py-3">
            {history.length === 0 && <p className="text-xs text-muted-foreground">No earlier published versions yet.</p>}
            {history.map((h) => (
              <div key={h.id} className="border-b border-border/50 py-1.5 last:border-0">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-foreground/90">Published {formatPublished(h.publishedAt)}</span>
                  <Button type="button" variant="ghost" size="sm" className={cn(FOCUS_RING, "min-h-11 rounded-lg text-xs font-semibold sm:min-h-7")} loading={busy === "revert"} disabled={disabled} onClick={() => requestRevert(h.id)}>
                    
                    Revert
                  </Button>
                </div>
                {confirmRevert === h.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-xs font-medium text-foreground shadow-2xs" role="alert">
                    <span>This replaces your current draft with that version.</span>
                    <Button type="button" size="xs" onClick={() => void revert(h.id)} className={cn("rounded-lg", FOCUS_RING)}>
                      Replace draft
                    </Button>
                    <Button type="button" size="xs" variant="ghost" onClick={() => setConfirmRevert(null)} className={cn("rounded-lg", FOCUS_RING)}>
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
