"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { CUSTOM_TEMPLATES, suggestSlug } from "@/lib/cms/custom-pages-shared";
import { TOGGLEABLE_PAGE_KEYS } from "@/lib/cms/shared";
import { api, errorCode, newIdempotencyKey } from "@/lib/editor/api-client";
import { checkPageForm, classifyPageOp, SLUG_ERROR_COPY, type SlugErrorCode } from "@/lib/editor/custom-pages-client";
import { t, type StringId } from "@/lib/editor/strings";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "../ui";
import { SeoPanel } from "./SeoPanel";
import { usePageSeo } from "./usePageSeo";

// 17.11 / 17.13 Pages tab: the built-in pages (switch the canvas), page settings for the current page (visibility switch for the four optional pages + search title and
// description), and the owner's own pages (create from a template, rename, duplicate, publish / unpublish, delete). Slug problems show inline under the field.
interface CustomPage { id: string; pageKey: string; slug: string; title: string; path: string; isPublished: boolean }
const TPL: Record<(typeof CUSTOM_TEMPLATES)[number], StringId> = { blank: "pages.tpl.blank", about: "pages.tpl.about", delivery: "pages.tpl.delivery", faq: "pages.tpl.faq", contact: "pages.tpl.contact", offer: "pages.tpl.offer" };
const input = "min-h-8 max-md:min-h-11 w-full rounded-md border bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";

export function PagesPanel({ pages, currentPage, onPage, readOnly }: { pages: { key: string; label: string; custom?: boolean }[]; currentPage: string; onPage: (key: string) => void; readOnly: boolean }) {
  const builtIn = pages.filter((p) => !p.custom && p.key !== "global");
  const isCustom = currentPage.startsWith("custom:");
  const isGlobal = currentPage === "global";
  return (
    <div className="flex flex-col gap-5" data-testid="pages-panel">
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">{t("shell.tab.pagesBody")}</p>
        <ul className="flex flex-col gap-1">
          {builtIn.map((p) => (
            <li key={p.key}>
              <Button variant={p.key === currentPage ? "secondary" : "ghost"} aria-current={p.key === currentPage ? "page" : undefined} className={cn(FOCUS_RING, "h-9 w-full justify-start max-md:min-h-11")} onClick={() => onPage(p.key)} data-page={p.key}>{p.label}</Button>
            </li>
          ))}
        </ul>
      </div>
      <section aria-label={t("pages.global")} className="flex flex-col gap-2 border-t pt-4" data-testid="global-pages">
        <h3 className="text-sm font-medium">{t("pages.global")}</h3>
        <p className="text-xs text-muted-foreground">{t("pages.globalBody")}</p>
        <Button variant={isGlobal ? "secondary" : "ghost"} aria-current={isGlobal ? "page" : undefined} className={cn(FOCUS_RING, "h-9 w-full justify-start max-md:min-h-11")} onClick={() => onPage("global")} data-page="global">{t("pages.global")}</Button>
      </section>
      {isGlobal ? null : <PageSettings pageKey={currentPage} readOnly={readOnly} showVisibility={!isCustom} />}
      <CustomPages currentPage={currentPage} onPage={onPage} readOnly={readOnly} />
    </div>
  );
}

function PageSettings({ pageKey, readOnly, showVisibility }: { pageKey: string; readOnly: boolean; showVisibility: boolean }) {
  const { state, reload } = usePageSeo(pageKey);
  const toggleable = (TOGGLEABLE_PAGE_KEYS as readonly string[]).includes(pageKey);
  const [busy, setBusy] = useState(false);
  const toggle = async (isEnabled: boolean) => {
    setBusy(true);
    const r = await api("PUT", "/api/dashboard/settings/pages", { pageKey, isEnabled, expectedVersion: state.version });
    setBusy(false);
    if (r.ok) { toast.success(t("pages.visibility.saved")); reload(); } else { toast.error(t(errorCode(r) === "stale_edit" ? "seo.stale" : "pages.visibility.failed")); reload(); }
  };
  return (
    <section aria-label={t("pages.settings")} className="flex flex-col gap-3 border-t pt-4" data-testid="page-settings">
      <h3 className="text-sm font-medium">{t("pages.settings")}</h3>
      {showVisibility ? (
        toggleable && state.isEnabled !== null ? (
          <label className="flex min-h-8 items-center justify-between gap-3 text-sm max-md:min-h-11">
            {t("pages.visibility")}
            <Switch checked={state.isEnabled} disabled={readOnly || busy} onCheckedChange={(v) => void toggle(v === true)} aria-label={t("pages.visibility")} data-testid="page-visibility" />
          </label>
        ) : <p className="text-xs text-muted-foreground">{t("pages.visibility.always")}</p>
      ) : null}
      <SeoPanel readOnly={readOnly} />
    </section>
  );
}

function CustomPages({ currentPage, onPage, readOnly }: { currentPage: string; onPage: (key: string) => void; readOnly: boolean }) {
  const router = useRouter();
  const [list, setList] = useState<{ pages: CustomPage[]; limit: number | null; used: number } | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ page: CustomPage; confirm: boolean } | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ pages: CustomPage[]; limit: number | null; used: number }>("GET", "/api/dashboard/pages/custom");
    if (r.ok && r.body) setList(r.body);
  }, []);
  useEffect(() => { const id = setTimeout(() => void load(), 0); return () => clearTimeout(id); }, [load]);
  const after = async () => { await load(); router.refresh(); };

  const act = async (p: CustomPage, what: "duplicate" | "publish" | "unpublish") => {
    const r = await api("POST", `/api/dashboard/pages/custom/${p.id}/${what}`, undefined, { idempotencyKey: what === "publish" ? newIdempotencyKey() : undefined });
    const out = classifyPageOp(r);
    if (out.kind === "ok") { toast.success(t("pages.done")); await after(); }
    else toast.error(out.kind === "slug" ? t(SLUG_ERROR_COPY[out.code]) : t("pages.err.generic"));
  };
  const remove = async (p: CustomPage, confirm: boolean) => {
    const r = await api("DELETE", `/api/dashboard/pages/custom/${p.id}${confirm ? "?confirm=1" : ""}`);
    const out = classifyPageOp(r);
    if (out.kind === "needs_confirm") return setDeleting({ page: p, confirm: true });
    setDeleting(null);
    if (out.kind === "ok") {
      toast.success(t("pages.done"));
      if (currentPage === p.pageKey) onPage("home"); else await after();
    } else toast.error(t("pages.err.generic"));
  };

  return (
    <section aria-label={t("pages.custom")} className="flex flex-col gap-3 border-t pt-4" data-testid="custom-pages">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t("pages.custom")}</h3>
        {list ? <span className="text-xs text-muted-foreground" data-testid="custom-used">{list.limit === null ? t("pages.custom.usedUnlimited", { used: list.used }) : t("pages.custom.used", { used: list.used, max: list.limit })}</span> : null}
      </div>
      {list && list.pages.length === 0 ? <p className="text-xs text-muted-foreground">{t("pages.custom.empty")}</p> : null}
      <ul className="flex flex-col gap-1">
        {list?.pages.map((p) => (
          <li key={p.id} className="flex flex-col gap-1">
            {renaming === p.id ? (
              <RenameRow page={p} onDone={async (ok) => { setRenaming(null); if (ok) await after(); }} />
            ) : (
              <div className="flex items-center gap-1">
                <Button variant={p.pageKey === currentPage ? "secondary" : "ghost"} aria-current={p.pageKey === currentPage ? "page" : undefined} aria-label={t("pages.open", { name: p.title })} className={cn(FOCUS_RING, "h-9 min-w-0 flex-1 justify-start max-md:min-h-11")} onClick={() => onPage(p.pageKey)} data-page={p.pageKey}>
                  <span className="truncate">{p.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{p.isPublished ? t("pages.published") : t("pages.draft")}</span>
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className={cn(FOCUS_RING, "size-9 max-md:size-11")} aria-label={t("pages.actions", { name: p.title })} disabled={readOnly} />}><MoreHorizontal className="size-4" aria-hidden="true" /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-40">
                    <DropdownMenuItem onClick={() => setRenaming(p.id)}>{t("pages.rename")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void act(p, "duplicate")}>{t("pages.duplicate")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void act(p, p.isPublished ? "unpublish" : "publish")}>{p.isPublished ? t("pages.unpublish") : t("pages.publish")}</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setDeleting({ page: p, confirm: false })}>{t("pages.delete")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </li>
        ))}
      </ul>
      {creating ? (
        <NewPageForm onCancel={() => setCreating(false)} onCreated={async (key) => { setCreating(false); await load(); onPage(key); }} />
      ) : (
        <Button variant="outline" size="sm" className="self-start gap-1.5 max-md:min-h-11" disabled={readOnly} onClick={() => setCreating(true)} data-testid="new-page"><Plus className="size-4" aria-hidden="true" />{t("pages.new")}</Button>
      )}
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => { if (!o) setDeleting(null); }} title={t("pages.delete.confirmTitle")} description={deleting?.confirm ? t("pages.delete.inUse") : t("pages.delete.confirmBody")} cancelLabel={t("publish.cancel")} confirmLabel={t("pages.delete")} destructive onConfirm={() => deleting && void remove(deleting.page, deleting.confirm)} />
    </section>
  );
}

function RenameRow({ page, onDone }: { page: CustomPage; onDone: (ok: boolean) => void }) {
  const [title, setTitle] = useState(page.title);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    const chk = checkPageForm(title, page.slug);
    if (!chk.ok) return setErr(t("pages.err.title"));
    const r = await api("PATCH", `/api/dashboard/pages/custom/${page.id}`, { title: chk.title });
    if (r.ok) return onDone(true);
    setErr(t("pages.err.generic"));
  };
  return (
    <div className="flex flex-col gap-1">
      <label className="sr-only" htmlFor={`rename-${page.id}`}>{t("pages.rename")}</label>
      <Input id={`rename-${page.id}`} autoFocus value={title} maxLength={120} aria-invalid={err ? true : undefined} className={input} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") onDone(false); }} />
      {err ? <p role="alert" className="text-xs text-destructive">{err}</p> : null}
      <div className="flex gap-2"><Button size="sm" onClick={() => void save()}>{t("pages.rename.save")}</Button><Button size="sm" variant="outline" onClick={() => onDone(false)}>{t("pages.new.cancel")}</Button></div>
    </div>
  );
}

function NewPageForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (pageKey: string) => void | Promise<void> }) {
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [template, setTemplate] = useState<(typeof CUSTOM_TEMPLATES)[number]>("blank");
  const [errs, setErrs] = useState<{ title?: string; slug?: string }>({});
  const [busy, setBusy] = useState(false);
  const eff = slugTouched ? slug : suggestSlug(title);
  const fieldOf = (code: SlugErrorCode) => (code === "plan_limit" ? "title" : "slug");
  const submit = async () => {
    const chk = checkPageForm(title, eff);
    if (!chk.ok) return setErrs(chk.field === "title" ? { title: t("pages.err.title") } : { slug: t(SLUG_ERROR_COPY[chk.code as SlugErrorCode]) });
    setBusy(true);
    const r = await api<{ pageKey?: string }>("POST", "/api/dashboard/pages/custom", { title: chk.title, slug: chk.slug, template });
    setBusy(false);
    const out = classifyPageOp(r);
    if (out.kind === "ok" && r.body?.pageKey) return void onCreated(r.body.pageKey);
    if (out.kind === "slug") return setErrs({ [fieldOf(out.code)]: t(SLUG_ERROR_COPY[out.code]) });
    setErrs({ title: t("pages.err.generic") });
  };
  return (
    <form className="flex flex-col gap-2 rounded-md border bg-card p-3" data-testid="new-page-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex flex-col gap-1">
        <label htmlFor="np-title" className="text-sm">{t("pages.new.name")}</label>
        <Input id="np-title" value={title} maxLength={120} aria-invalid={errs.title ? true : undefined} aria-describedby={errs.title ? "np-title-err" : undefined} className={input} onChange={(e) => { setTitle(e.target.value); setErrs({}); }} />
        {errs.title ? <p id="np-title-err" role="alert" className="text-xs text-destructive" data-testid="np-error">{errs.title}</p> : null}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="np-slug" className="text-sm">{t("pages.new.address")}</label>
        <Input id="np-slug" value={eff} maxLength={60} autoComplete="off" aria-invalid={errs.slug ? true : undefined} aria-describedby={errs.slug ? "np-slug-err" : "np-slug-hint"} className={input} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); setErrs({}); }} />
        <p id="np-slug-hint" className="text-xs text-muted-foreground">{t("pages.new.addressHint", { slug: eff || "…" })}</p>
        {errs.slug ? <p id="np-slug-err" role="alert" className="text-xs text-destructive" data-testid="np-error">{errs.slug}</p> : null}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="np-tpl" className="text-sm">{t("pages.new.template")}</label>
        <select id="np-tpl" value={template} className={input} onChange={(e) => setTemplate(e.target.value as (typeof CUSTOM_TEMPLATES)[number])}>
          {CUSTOM_TEMPLATES.map((k) => <option key={k} value={k}>{t(TPL[k])}</option>)}
        </select>
      </div>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy}>{t("pages.new.create")}</Button><Button type="button" size="sm" variant="outline" onClick={onCancel}>{t("pages.new.cancel")}</Button></div>
    </form>
  );
}
