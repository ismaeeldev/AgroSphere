"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t } from "@/lib/editor/strings";
import { PAGE_PATHS, listCustomPages } from "@/lib/cms/page-paths";
import { parseNavLink } from "@/lib/cms/nav-model";
import { buildLinkValue, parseLinkValue, type LinkKind } from "@/lib/cms/link-refs";
import { PICKER_DEBOUNCE_MS, isPageHidden, navigate, pickerUrl, toDisabledPages, toPickerItems, type PickerItem, type PickerKind } from "@/lib/cms/editor-picker-logic";
import { safeMarkdownHref } from "@/lib/cms/editor-inline-markdown";

// Module 17.4 / 17.16 section 11: the link picker. Tabs Page, Product, Category, Web address, Phone / WhatsApp / Email. It stores a TYPED reference
// (lib/cms/link-refs.ts), so a renamed slug or page path never breaks the link. Product and Category tabs are searchable lists of the tenant's own records
// (debounced, keyboard navigable, ARIA combobox); the Page tab warns when the chosen page is turned off. `markdown` mode (the Link button of the Markdown
// toolbar) offers only targets the storefront's safe Markdown allows: a full web address or an email / WhatsApp link.
type Tab = "page" | "product" | "category" | "web" | "contact";
const ALL_TABS: { id: Tab; label: "link.tab.page" | "link.tab.product" | "link.tab.category" | "link.tab.web" | "link.tab.contact" }[] = [
  { id: "page", label: "link.tab.page" },
  { id: "product", label: "link.tab.product" },
  { id: "category", label: "link.tab.category" },
  { id: "web", label: "link.tab.web" },
  { id: "contact", label: "link.tab.contact" },
];
const PAGE_LABEL: Record<string, string> = {
  home: "Home", about: "About", products: "Products", "case-studies": "Case studies", "nearby-help": "Nearby help", "precision-dose": "Precision dose", bundles: "Bundles", diagnose: "Diagnose",
};
const PAGE_CHOICES = Object.keys(PAGE_PATHS).filter((k) => k in PAGE_LABEL);

type Contact = "phone" | "whatsapp" | "email";
function initial(value: string, markdown: boolean): { tab: Tab; text: string; contact: Contact } {
  if (/^custom:[a-z0-9]{8,32}$/.test(value)) return { tab: "page", text: value, contact: "phone" }; // 17.10 10.4: a custom page in the menu
  const p = parseLinkValue(value);
  if (!p) return { tab: markdown ? "web" : "page", text: "", contact: markdown ? "email" : "phone" };
  if (p.kind === "page" || p.kind === "product" || p.kind === "category" || p.kind === "web") return { tab: p.kind, text: p.ref, contact: "phone" };
  return { tab: "contact", text: p.ref, contact: p.kind as Contact };
}

// The disabled-page list is fetched once per editor session (a few bytes) and shared by every picker.
let disabledCache: { at: number; list: string[] } | null = null;
const DISABLED_TTL_MS = 30_000;

function useDisabledPages(): string[] | null {
  const [list, setList] = useState<string[] | null>(disabledCache ? disabledCache.list : null);
  useEffect(() => {
    if (disabledCache && Date.now() - disabledCache.at < DISABLED_TTL_MS) return;
    const ctl = new AbortController();
    fetch("/api/dashboard/editor/page-state", { signal: ctl.signal, credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (!b) return;
        disabledCache = { at: Date.now(), list: toDisabledPages(b) };
        setList(disabledCache.list);
      })
      .catch(() => undefined); // best effort: no warning when the list could not be read
    return () => ctl.abort();
  }, []);
  return list;
}

/** Searchable list of the tenant's products or categories (ARIA combobox: input + listbox, Up / Down / Enter / Esc). */
function EntityPicker({ kind, selectedId, disabled, autoFocus, onPick, uid, errId, error }: { kind: PickerKind; selectedId: string; disabled?: boolean; autoFocus?: boolean; onPick: (item: PickerItem) => void; uid: string; errId: string; error: boolean }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<PickerItem[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "failed">("loading");
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const composing = useRef(false);
  const listId = `${uid}-list`;
  useEffect(() => {
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(pickerUrl(kind, q), { signal: ctl.signal, credentials: "same-origin" });
        if (!res.ok) throw new Error(String(res.status));
        setItems(toPickerItems(kind, await res.json()));
        setActive(-1);
        setState("ok");
      } catch (e) {
        if ((e as { name?: string })?.name !== "AbortError") setState("failed");
      }
    }, q ? PICKER_DEBOUNCE_MS : 0);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [kind, q, retry]);
  const choose = (it: PickerItem) => {
    setPicked(it.name);
    onPick(it);
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (composing.current) return;
    if (e.key === "Enter") {
      if (active >= 0 && items[active]) {
        e.preventDefault();
        choose(items[active]);
      }
      return;
    }
    const n = navigate(active, e.key, items.length);
    if (n === null) return;
    e.preventDefault();
    setActive(n);
    document.getElementById(`${uid}-opt-${n}`)?.scrollIntoView?.({ block: "nearest" });
  };
  return (
    <>
      <label htmlFor={`${uid}-in`} className="text-xs font-medium">{t(kind === "product" ? "link.search.product" : "link.search.category")}</label>
      <input
        id={`${uid}-in`}
        type="text"
        role="combobox"
        aria-expanded={state === "ok" && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${uid}-opt-${active}` : undefined}
        aria-invalid={error || undefined}
        aria-describedby={error ? errId : undefined}
        value={q}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        maxLength={80}
        onChange={(e) => setQ(e.target.value)}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; }}
        onKeyDown={onKey}
        className={"h-9 w-full rounded-md border bg-background px-2 text-sm " + FOCUS_RING}
      />
      <ul id={listId} role="listbox" aria-label={t(kind === "product" ? "link.tab.product" : "link.tab.category")} className="max-h-44 overflow-auto rounded-md border bg-background" data-testid={`link-${kind}-list`}>
        {items.map((it, i) => (
          <li
            key={it.id}
            id={`${uid}-opt-${i}`}
            role="option"
            aria-selected={it.id === selectedId}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(it)}
            className={`cursor-pointer px-2 py-1.5 text-sm ${i === active ? "bg-accent" : ""} ${it.id === selectedId ? "font-medium" : ""}`}
          >
            {it.name}
          </li>
        ))}
      </ul>
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground" data-testid="link-search-status">
        {state === "loading" ? t("link.search.loading") : state === "failed" ? "" : items.length === 0 ? t("link.search.none") : picked ? t("link.search.picked", { name: picked }) : t("link.search.count", { n: items.length })}
      </p>
      {state === "failed" ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {t("link.search.failed")}{" "}
          <button type="button" className={`underline ${FOCUS_RING}`} onClick={() => { setState("loading"); setRetry((n) => n + 1); }}>{t("publish.tryAgain")}</button>
        </p>
      ) : null}
    </>
  );
}

export function LinkPicker({ value, onApply, disabled, autoFocus, markdown, nav }: { value: string; onApply: (stored: string) => void; disabled?: boolean; autoFocus?: boolean; markdown?: boolean; /** 17.10 10.4: header / footer menu links: no phone / e-mail tab, and the owner's custom pages are listed under Page. */ nav?: boolean }) {
  const start = initial(value, !!markdown);
  const TABS = markdown ? ALL_TABS.filter((x) => x.id === "web" || x.id === "contact") : nav ? ALL_TABS.filter((x) => x.id !== "contact") : ALL_TABS;
  const customPages = nav ? listCustomPages() : [];
  const [tab, setTab] = useState<Tab>(start.tab);
  const [text, setText] = useState(start.text);
  const [contact, setContact] = useState<Contact>(start.contact);
  const [error, setError] = useState<string | null>(null);
  const disabledPages = useDisabledPages();
  const uid = useId();
  const errId = `${uid}-err`;
  const kindOf = (): LinkKind => (tab === "contact" ? contact : tab);
  const apply = () => {
    const stored = nav && tab === "page" && text.startsWith("custom:") ? (parseNavLink(text) ? text : null) : buildLinkValue(kindOf(), text);
    if (!stored || (nav && !parseNavLink(stored))) return setError(t("link.error"));
    if (markdown && !safeMarkdownHref(parseLinkValue(stored)?.href ?? "")) return setError(t("md.badLink"));
    setError(null);
    onApply(stored);
  };
  const reset = (next: Tab) => { setTab(next); setText(""); setError(null); };
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (n < 0) return;
    e.preventDefault();
    const next = TABS[(n + TABS.length) % TABS.length].id;
    reset(next);
    document.getElementById(`${uid}-tab-${next}`)?.focus();
  };
  const hasErr = error !== null;
  const inputProps = { id: `${uid}-in`, value: text, disabled, "aria-invalid": hasErr || undefined, "aria-describedby": hasErr ? errId : undefined, onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setText(e.target.value); setError(null); } };
  const cls = "h-9 w-full rounded-md border bg-background px-2 text-sm " + FOCUS_RING;
  const hiddenPage = tab === "page" && isPageHidden(disabledPages, text);
  const contactKinds = markdown ? (["whatsapp", "email"] as const) : (["phone", "whatsapp", "email"] as const);
  return (
    <div className="flex flex-col gap-2" data-testid="link-picker">
      <div role="tablist" aria-label={t("link.title")} className="flex flex-wrap gap-1">
        {TABS.map((tb, i) => (
          <button
            key={tb.id}
            id={`${uid}-tab-${tb.id}`}
            role="tab"
            type="button"
            aria-selected={tab === tb.id}
            aria-controls={`${uid}-panel`}
            tabIndex={tab === tb.id ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => reset(tb.id)}
            className={`rounded-md border px-2 py-1 text-xs ${tab === tb.id ? "bg-primary text-primary-foreground" : "bg-background"} ${FOCUS_RING}`}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${tab}`} className="flex flex-col gap-2">
        {tab === "page" ? (
          <>
            <label htmlFor={`${uid}-in`} className="text-xs font-medium">{t("link.page.pick")}</label>
            <select {...{ id: `${uid}-in`, value: text, disabled, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => { setText(e.target.value); setError(null); } }} autoFocus={autoFocus} className={cls} aria-invalid={hasErr || undefined} aria-describedby={hasErr ? errId : hiddenPage ? `${uid}-hidden` : undefined}>
              <option value="" disabled>{t("link.page.pick")}</option>
              {PAGE_CHOICES.map((k) => <option key={k} value={k}>{PAGE_LABEL[k]}{isPageHidden(disabledPages, k) ? " (off)" : ""}</option>)}
              {customPages.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            {hiddenPage ? <p id={`${uid}-hidden`} role="status" data-testid="link-page-hidden" className="rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-xs font-medium text-warning-ink">{t("link.page.hidden")}</p> : null}
          </>
        ) : tab === "product" || tab === "category" ? (
          <EntityPicker kind={tab} selectedId={text} disabled={disabled} autoFocus={autoFocus} uid={uid} errId={errId} error={hasErr} onPick={(it) => { setText(it.id); setError(null); }} />
        ) : tab === "web" ? (
          <>
            <label htmlFor={`${uid}-in`} className="text-xs font-medium">{t("link.web.label")}</label>
            <input {...inputProps} autoFocus={autoFocus} type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={200} className={cls} />
            <p className="text-xs text-muted-foreground">{markdown ? t("md.badLink") : t("link.web.hint")}</p>
          </>
        ) : (
          <>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-xs font-medium">{t("link.contact.kind")}</legend>
              {contactKinds.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input type="radio" name={`${uid}-contact`} checked={contact === c} disabled={disabled} onChange={() => { setContact(c); setText(""); setError(null); }} className={FOCUS_RING} />
                  {t(c === "phone" ? "link.contact.phone" : c === "whatsapp" ? "link.contact.whatsapp" : "link.contact.email")}
                </label>
              ))}
            </fieldset>
            <label htmlFor={`${uid}-in`} className="text-xs font-medium">{t(contact === "phone" ? "link.phone.label" : contact === "whatsapp" ? "link.whatsapp.label" : "link.email.label")}</label>
            <input {...inputProps} autoFocus={autoFocus} type={contact === "email" ? "email" : "tel"} autoComplete="off" spellCheck={false} maxLength={120} className={cls} />
            {contact !== "email" ? <p className="text-xs text-muted-foreground">{t(contact === "phone" ? "link.phoneHint" : "link.waHint")}</p> : null}
          </>
        )}
        {hasErr ? <p id={errId} role="alert" className="text-xs font-medium text-destructive">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="button" size="sm" disabled={disabled || !text} onClick={apply} className={FOCUS_RING}>{t("link.apply")}</Button>
        </div>
      </div>
    </div>
  );
}
