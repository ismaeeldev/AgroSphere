"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import { toast } from "@/lib/toast";
import { FieldError, FormFooter, FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  META_DESCRIPTION_GUIDE,
  META_DESCRIPTION_MAX,
  META_TITLE_GUIDE,
  META_TITLE_MAX,
  SETTINGS_PAGE_KEYS,
  PAGE_LABELS,
  type PageConfigDTO,
  type PageKey,
} from "@/lib/cms/shared";
import { CmsImageSlot } from "./CmsImageSlot";
import { FOCUS_RING, cmsRequest, isStaleError } from "./cms-client";
import { StaleEditBanner } from "@/components/dashboard/forms/StaleEditBanner";
import { Button } from "@/components/ui/button";

type Draft = { metaTitle: string; metaDescription: string; ogImage: string | null };

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function toDraft(c: PageConfigDTO): Draft {
  return { metaTitle: c.metaTitle, metaDescription: c.metaDescription, ogImage: c.ogImage };
}

function Counter({ length, guide }: { length: number; guide: number }) {
  return (
    <span className={cn("font-mono text-xs tabular-nums", length > guide ? "text-warning-ink" : "text-muted-foreground")}>
      {length}/{guide} characters recommended
    </span>
  );
}

export function SeoEditor({ initial, domain }: { initial: PageConfigDTO[]; domain: string }) {
  const [saved, setSaved] = useState<Record<string, Draft>>(() => Object.fromEntries(initial.map((c) => [c.pageKey, toDraft(c)])));
  const [pageKey, setPageKey] = useState<PageKey>("home");
  const [drafts, setDrafts] = useState<Record<string, Draft>>(saved);
  const [saving, setSaving] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Per-page optimistic-concurrency tokens: the version each page had when it was loaded / last saved here.
  const [versions, setVersions] = useState<Record<string, string>>(() => Object.fromEntries(initial.map((c) => [c.pageKey, c.version])));
  const [stale, setStale] = useState(false);

  const d = drafts[pageKey];
  const dirty = JSON.stringify(d) !== JSON.stringify(saved[pageKey]);
  // Edits made on OTHER pages stay in `drafts` when you switch, so the leave-page guard must look at every page, not just the selected one.
  const dirtyPages = Object.keys(saved).filter((k) => JSON.stringify(drafts[k]) !== JSON.stringify(saved[k]));
  const anyDirty = dirtyPages.length > 0;
  const patch = (p: Partial<Draft>) => setDrafts((s) => ({ ...s, [pageKey]: { ...s[pageKey], ...p } }));

  async function save(overwrite = false) {
    if (saving || !dirty || uploadBusy) return;
    setErrors({});
    setFormError(null);
    setSaving(true);
    const res = await cmsRequest<{ page: PageConfigDTO }>("/api/dashboard/settings/seo", "PUT", { pageKey, ...d, ...(overwrite ? {} : { expectedVersion: versions[pageKey] }) });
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
    const next = toDraft(res.data.page);
    setStale(false);
    setVersions((v) => ({ ...v, [pageKey]: res.data.page.version }));
    setSaved((s) => ({ ...s, [pageKey]: next }));
    setDrafts((s) => ({ ...s, [pageKey]: next }));
    toast.success(`${PAGE_LABELS[pageKey]} SEO saved.`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form className="space-y-5 lg:col-span-2" noValidate onSubmit={(ev) => { ev.preventDefault(); void save(); }}>
        <FormSectionCard id="seo-page-card" title="Search and sharing" description="How this page appears in search results and when its link is shared.">
        <div className="space-y-1.5 sm:max-w-xs">
          <Label htmlFor="seo-page">Page</Label>
          <Select value={pageKey} onValueChange={(v) => v && (setErrors({}), setFormError(null), setStale(false), setPageKey(v as PageKey))} items={SETTINGS_PAGE_KEYS.map((k) => ({ value: k, label: PAGE_LABELS[k] }))}>
            <SelectTrigger id="seo-page" className={cn("w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
              {SETTINGS_PAGE_KEYS.map((k) => (
                <SelectItem key={k} value={k}>
                  {PAGE_LABELS[k]}{dirtyPages.includes(k) ? " (unsaved)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <Label htmlFor="seo-title">Meta title</Label>
            <Counter length={d.metaTitle.length} guide={META_TITLE_GUIDE} />
          </div>
          <Input id="seo-title" value={d.metaTitle} maxLength={META_TITLE_MAX} onChange={(e) => patch({ metaTitle: e.target.value })} aria-invalid={!!errors.metaTitle} aria-describedby={errors.metaTitle ? "seo-title-error" : undefined} className={FOCUS_RING} />
          <FieldError id="seo-title-error" message={errors.metaTitle} />
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <Label htmlFor="seo-desc">Meta description</Label>
            <Counter length={d.metaDescription.length} guide={META_DESCRIPTION_GUIDE} />
          </div>
          <Textarea id="seo-desc" rows={3} value={d.metaDescription} maxLength={META_DESCRIPTION_MAX} onChange={(e) => patch({ metaDescription: e.target.value })} aria-invalid={!!errors.metaDescription} aria-describedby={errors.metaDescription ? "seo-desc-error" : undefined} className={FOCUS_RING} />
          <FieldError id="seo-desc-error" message={errors.metaDescription} />
        </div>

        <CmsImageSlot label="Social share image" shape="og" value={d.ogImage} onChange={(u) => patch({ ogImage: u })} onBusyChange={setUploadBusy} hint="Recommended 1200 × 630 px." error={errors.ogImage} />

        </FormSectionCard>

        {stale && <StaleEditBanner message="Someone else saved this page's search settings since you opened them. Reload to see theirs, or save yours to replace them." onReload={() => window.location.reload()} onOverwrite={() => void save(true)} busy={saving} />}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground">
          <span>Empty fields fall back to your store's default title, description and image.</span>
          <Button type="button" size="sm" variant="outline" disabled={!d.metaTitle && !d.metaDescription && !d.ogImage} onClick={() => patch({ metaTitle: "", metaDescription: "", ogImage: null })}>Reset to default</Button>
        </div>
        {/* The footer guards the selected page; this covers edits left on another page. */}
        {anyDirty && !dirty && <UnsavedChangesGuard dirty description="You have unsaved SEO edits on another page. Leave and discard them?" />}
        <FormFooter
          dirty={dirty}
          saving={saving}
          error={formError}
          saveLabel="Save SEO"
          disabled={uploadBusy}
          onDiscard={() => { setDrafts((s) => ({ ...s, [pageKey]: saved[pageKey] })); setErrors({}); setFormError(null); }}
        />
      </form>

      <aside className="order-first space-y-4 lg:order-last lg:col-span-1">
       <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-xs" aria-label="Search result preview" data-testid="serp-card">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Search result</p>
          <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">Google-style</span>
        </div>
        <p className="truncate text-xs text-muted-foreground">{domain}{pageKey === "home" ? "" : ` › ${pageKey}`}</p>
        <p className="mt-0.5 line-clamp-2 break-words text-lg leading-snug text-[#1a0dab] dark:text-[#8ab4f8]">{truncate(d.metaTitle || `${PAGE_LABELS[pageKey]} page title`, 60)}</p>
        <p className="mt-1 line-clamp-3 text-sm leading-snug text-muted-foreground">{truncate(d.metaDescription || "Your page description appears here.", 160)}</p>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Search engines cut long titles (~60 characters) and descriptions (~160) like this.</p>
       </div>
       <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-xs backdrop-blur-xs lg:sticky lg:top-6" aria-label="Link preview">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Link preview</p>
          <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">Open Graph</span>
        </div>
        <div className="w-full overflow-hidden rounded-xl border border-border/80 bg-background shadow-2xs" data-testid="og-card">
          {d.ogImage ? (
            <img src={d.ogImage} alt="" className="aspect-[1.91/1] w-full object-cover" />
          ) : (
            <div className="aspect-[1.91/1] w-full bg-muted/50" aria-hidden="true" />
          )}
          <div className="space-y-1 border-t border-border/60 p-3.5">
            <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{domain}</p>
            <p className="line-clamp-1 break-words text-sm font-semibold text-foreground">{d.metaTitle || `${PAGE_LABELS[pageKey]} page title`}</p>
            <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{d.metaDescription || "Your page description appears here."}</p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Approximate. Search engines and social apps may crop or reword it.</p>
       </div>
      </aside>
    </div>
  );
}
