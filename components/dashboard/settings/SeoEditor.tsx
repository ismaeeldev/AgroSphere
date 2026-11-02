/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  META_DESCRIPTION_GUIDE,
  META_DESCRIPTION_MAX,
  META_TITLE_GUIDE,
  META_TITLE_MAX,
  PAGE_KEYS,
  PAGE_LABELS,
  type PageConfigDTO,
  type PageKey,
} from "@/lib/cms/shared";
import { CmsImageSlot } from "./CmsImageSlot";
import { FOCUS_RING, cmsRequest } from "./cms-client";

type Draft = { metaTitle: string; metaDescription: string; ogImage: string | null };

function toDraft(c: PageConfigDTO): Draft {
  return { metaTitle: c.metaTitle, metaDescription: c.metaDescription, ogImage: c.ogImage };
}

function Counter({ length, guide }: { length: number; guide: number }) {
  return (
    <span className={cn("text-xs tabular-nums", length > guide ? "text-warning" : "text-muted-foreground")}>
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

  const d = drafts[pageKey];
  const dirty = JSON.stringify(d) !== JSON.stringify(saved[pageKey]);
  const patch = (p: Partial<Draft>) => setDrafts((s) => ({ ...s, [pageKey]: { ...s[pageKey], ...p } }));

  async function save() {
    setErrors({});
    setSaving(true);
    const res = await cmsRequest<{ page: PageConfigDTO }>("/api/dashboard/settings/seo", "PUT", { pageKey, ...d });
    setSaving(false);
    if (!res.ok) {
      if (res.error.fields) setErrors(res.error.fields);
      toast.error(res.error.message);
      return;
    }
    const next = toDraft(res.data.page);
    setSaved((s) => ({ ...s, [pageKey]: next }));
    setDrafts((s) => ({ ...s, [pageKey]: next }));
    toast.success(`${PAGE_LABELS[pageKey]} SEO saved.`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <div className="max-w-xs space-y-1.5">
          <Label htmlFor="seo-page">Page</Label>
          <Select value={pageKey} onValueChange={(v) => v && (setErrors({}), setPageKey(v as PageKey))} items={PAGE_KEYS.map((k) => ({ value: k, label: PAGE_LABELS[k] }))}>
            <SelectTrigger id="seo-page" className={cn("w-full", FOCUS_RING)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAGE_KEYS.map((k) => (
                <SelectItem key={k} value={k}>
                  {PAGE_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="max-w-2xl space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="seo-title">Meta title</Label>
            <Counter length={d.metaTitle.length} guide={META_TITLE_GUIDE} />
          </div>
          <Input id="seo-title" value={d.metaTitle} maxLength={META_TITLE_MAX} onChange={(e) => patch({ metaTitle: e.target.value })} aria-invalid={!!errors.metaTitle} className={FOCUS_RING} />
          {errors.metaTitle && <p className="text-xs text-destructive">{errors.metaTitle}</p>}
        </div>

        <div className="max-w-2xl space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="seo-desc">Meta description</Label>
            <Counter length={d.metaDescription.length} guide={META_DESCRIPTION_GUIDE} />
          </div>
          <Textarea id="seo-desc" rows={3} value={d.metaDescription} maxLength={META_DESCRIPTION_MAX} onChange={(e) => patch({ metaDescription: e.target.value })} aria-invalid={!!errors.metaDescription} className={FOCUS_RING} />
          {errors.metaDescription && <p className="text-xs text-destructive">{errors.metaDescription}</p>}
        </div>

        <CmsImageSlot label="Social share image" shape="og" value={d.ogImage} onChange={(u) => patch({ ogImage: u })} onBusyChange={setUploadBusy} hint="Recommended 1200 × 630 px." error={errors.ogImage} />

        <Button type="button" onClick={save} disabled={saving || !dirty || uploadBusy} className={cn("min-w-28", FOCUS_RING)}>
          {saving ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Saving
            </>
          ) : (
            "Save SEO"
          )}
        </Button>
      </div>

      <aside className="lg:col-span-1">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Link preview</p>
        <div className="w-full max-w-md border rounded-lg overflow-hidden" data-testid="og-card">
          {d.ogImage ? (
            <img src={d.ogImage} alt="" className="aspect-[1.91/1] object-cover w-full" />
          ) : (
            <div className="aspect-[1.91/1] w-full bg-muted" aria-hidden="true" />
          )}
          <div className="p-3">
            <p className="text-xs text-muted-foreground uppercase">{domain}</p>
            <p className="text-sm font-medium line-clamp-1">{d.metaTitle || `${PAGE_LABELS[pageKey]} page title`}</p>
            <p className="text-xs text-muted-foreground line-clamp-2">{d.metaDescription || "Your page description appears here."}</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
