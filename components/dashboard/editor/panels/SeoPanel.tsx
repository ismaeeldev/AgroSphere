"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { SEO_DESC_RANGE, SEO_TITLE_RANGE } from "@/lib/editor/checks";
import { t } from "@/lib/editor/strings";
import { toast } from "@/lib/toast";
import { useEditorStore } from "@/stores/editorStore";
import { usePageSeo } from "./usePageSeo";

// 17.11 SEO for the CURRENT page: title and description with live counters (30-60 / 70-160 characters, advisory) through the existing SEO save route.
export function SeoPanel({ readOnly }: { readOnly: boolean }) {
  const pageKey = useEditorStore((s) => s.pageKey);
  const { state, save, reload } = usePageSeo(pageKey);
  if (state.status === "loading") return <p className="text-sm text-muted-foreground" role="status">{t("seo.loading")}</p>;
  if (state.status === "none" || state.status === "error" || !state.seo) return state.status === "error" ? <p className="text-sm text-destructive" role="alert">{t("seo.failed")}</p> : null;
  return <SeoForm key={`${pageKey}:${state.version ?? ""}:${state.seo.title.length}`} initial={state.seo} readOnly={readOnly} save={save} reload={reload} />;
}

function SeoForm({ initial, readOnly, save, reload }: { initial: { title: string; description: string }; readOnly: boolean; save: (t: string, d: string) => Promise<"ok" | "stale" | "error">; reload: () => void }) {
  const id = useId();
  const [title, setTitle] = useState(initial.title);
  const [desc, setDesc] = useState(initial.description);
  const [busy, setBusy] = useState(false);
  const tl = title.trim().length;
  const dl = desc.trim().length;
  const tOk = tl >= SEO_TITLE_RANGE[0] && tl <= SEO_TITLE_RANGE[1];
  const dOk = dl >= SEO_DESC_RANGE[0] && dl <= SEO_DESC_RANGE[1];
  const run = async () => {
    setBusy(true);
    const r = await save(title.trim(), desc.trim());
    setBusy(false);
    if (r === "ok") toast.success(t("seo.saved"));
    else { toast.error(t(r === "stale" ? "seo.stale" : "seo.failed")); if (r === "stale") reload(); }
  };
  const input = "w-full rounded-md border bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";
  return (
    <div className="flex flex-col gap-3" data-testid="seo-panel">
      <h3 className="text-sm font-medium">{t("seo.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("seo.intro")}</p>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-t`} className="text-sm">{t("seo.fieldTitle")}</label>
        <input id={`${id}-t`} value={title} maxLength={70} disabled={readOnly} aria-describedby={`${id}-tc`} className={`${input} min-h-8 max-md:min-h-11`} onChange={(e) => setTitle(e.target.value)} />
        <p id={`${id}-tc`} data-testid="seo-title-count" className={`text-xs ${tOk ? "text-muted-foreground" : "text-warning-ink"}`}>{t("seo.count", { n: tl, min: SEO_TITLE_RANGE[0], max: SEO_TITLE_RANGE[1] })}</p>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-d`} className="text-sm">{t("seo.fieldDesc")}</label>
        <textarea id={`${id}-d`} value={desc} rows={4} maxLength={200} disabled={readOnly} aria-describedby={`${id}-dc`} className={`${input} py-2`} onChange={(e) => setDesc(e.target.value)} />
        <p id={`${id}-dc`} data-testid="seo-desc-count" className={`text-xs ${dOk ? "text-muted-foreground" : "text-warning-ink"}`}>{t("seo.count", { n: dl, min: SEO_DESC_RANGE[0], max: SEO_DESC_RANGE[1] })}</p>
      </div>
      <Button size="sm" className="self-start" disabled={readOnly || busy} onClick={() => void run()}>{t("seo.save")}</Button>
    </div>
  );
}
