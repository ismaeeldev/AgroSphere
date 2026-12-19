"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorCode } from "@/lib/editor/api-client";
import { customPageIdOf, isCustomPageKey } from "@/lib/cms/custom-pages-shared";
import type { SeoInput } from "@/lib/editor/checks";

// 17.11: the current page's search title / description (built-in pages: PageConfig through the SEO route; custom pages: the custom-page record).
export interface PageSeoState {
  status: "loading" | "ready" | "none" | "error";
  seo: SeoInput | null;
  version: string | null;
  /** built-in pages only: is the page shown in the store (toggleable pages) */
  isEnabled: boolean | null;
}

type PageCfg = { pageKey: string; version: string; isEnabled: boolean; metaTitle: string; metaDescription: string; ogImage: string | null };

export function usePageSeo(pageKey: string, enabled = true) {
  const [state, setState] = useState<PageSeoState>({ status: "loading", seo: null, version: null, isEnabled: null });
  const [tick, setTick] = useState(0);
  const [ogImage, setOg] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void (async () => {
      if (isCustomPageKey(pageKey)) {
        const r = await api<{ page?: { metaTitle: string | null; metaDescription: string | null } }>("GET", `/api/dashboard/pages/custom/${customPageIdOf(pageKey)}`);
        if (!live) return;
        const p = r.body?.page;
        setState(r.ok && p ? { status: "ready", seo: { title: p.metaTitle ?? "", description: p.metaDescription ?? "" }, version: null, isEnabled: null } : { status: "error", seo: null, version: null, isEnabled: null });
        return;
      }
      const r = await api<{ pages?: PageCfg[] }>("GET", "/api/dashboard/settings/seo");
      if (!live) return;
      if (!r.ok) return setState({ status: "error", seo: null, version: null, isEnabled: null });
      const p = r.body?.pages?.find((x) => x.pageKey === pageKey);
      if (!p) return setState({ status: "none", seo: null, version: null, isEnabled: null });
      setOg(p.ogImage);
      setState({ status: "ready", seo: { title: p.metaTitle, description: p.metaDescription }, version: p.version, isEnabled: p.isEnabled });
    })();
    return () => { live = false; };
  }, [pageKey, enabled, tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const save = useCallback(async (title: string, description: string): Promise<"ok" | "stale" | "error"> => {
    if (isCustomPageKey(pageKey)) {
      const r = await api("PATCH", `/api/dashboard/pages/custom/${customPageIdOf(pageKey)}`, { metaTitle: title, metaDescription: description });
      if (r.ok) { setState((s) => ({ ...s, seo: { title, description } })); return "ok"; }
      return "error";
    }
    const r = await api<{ page?: PageCfg }>("PUT", "/api/dashboard/settings/seo", { pageKey, metaTitle: title, metaDescription: description, ogImage, expectedVersion: state.version });
    if (r.ok && r.body?.page) { setState((s) => ({ ...s, seo: { title: r.body!.page!.metaTitle, description: r.body!.page!.metaDescription }, version: r.body!.page!.version })); return "ok"; }
    return r.status === 409 || errorCode(r) === "stale_edit" ? "stale" : "error";
  }, [pageKey, ogImage, state.version]);
  return { state, reload, save };
}
