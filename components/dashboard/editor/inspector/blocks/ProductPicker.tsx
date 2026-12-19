"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import { canPickMore, pickedIds, PRODUCT_PICK_MAX, type PickerProduct } from "@/lib/editor/product-picker";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { ListItemEditor } from "../ListItemEditor";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";

// 17.12 product picker: a searchable, keyboard-operable list of the tenant's products (GET /api/dashboard/editor/products?q=). Picking stores the product id
// (list `items`, field `productId`, max 8); the chosen products are shown by name in the shared ListItemEditor (reorder / remove with Undo).
type State = { kind: "loading" } | { kind: "ready"; products: PickerProduct[] } | { kind: "error" };

export function ProductPicker({ sectionKey }: { sectionKey: string }) {
  const id = useId();
  const spec = getBlockDefinition("product-highlights")!.fields.lists[0];
  const fields = useEditorStore((s) => s.doc.fields[sectionKey]);
  const readOnly = useEditorStore((s) => s.readOnly || s.sessionEnded);
  const dispatch = useEditorStore((s) => s.dispatch);
  const announce = useEditorStore((s) => s.announce);
  const picked = pickedIds(fields);
  const [q, setQ] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const names = useRef(new Map<string, PickerProduct>());
  const seq = useRef(0);

  useEffect(() => {
    const ctl = new AbortController();
    const n = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/dashboard/editor/products?q=${encodeURIComponent(q)}`, { signal: ctl.signal, credentials: "same-origin" });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as { products: PickerProduct[] };
        if (n !== seq.current) return;
        for (const p of j.products) names.current.set(p.id, p);
        setState({ kind: "ready", products: j.products });
        setActive(0);
      } catch (e) {
        if ((e as Error).name !== "AbortError" && n === seq.current) setState({ kind: "error" });
      }
    }, q ? 250 : 0);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [q]);

  const products = state.kind === "ready" ? state.products : [];
  const full = !canPickMore(picked.length);
  const pick = (p: PickerProduct) => {
    if (readOnly || full || picked.includes(p.id)) return;
    names.current.set(p.id, p);
    if (dispatch({ type: "set-field", key: sectionKey, field: `list:items:${picked.length}:productId`, value: p.id })) announce(t("picker.added", { name: p.name }));
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(products.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && open && products[active]) { e.preventDefault(); pick(products[active]); }
    else if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); }
  };
  const nameOf = (pid: string) => names.current.get(pid)?.name ?? t("picker.unknown");

  return (
    <div className="flex flex-col gap-3" data-testid="product-picker">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-q`} className="text-sm">{t("picker.search")}</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input id={`${id}-q`} type="search" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && products[active] ? `${id}-o-${active}` : undefined} value={q} disabled={readOnly || full} maxLength={80} autoComplete="off" placeholder={t("picker.placeholder")} className="min-h-8 w-full rounded-md border bg-card pl-8 pr-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11" onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} />
        </div>
        {full ? <p className="text-xs text-muted-foreground" data-testid="picker-full">{t("picker.full", { max: PRODUCT_PICK_MAX })}</p> : null}
      </div>
      {open && !full ? (
        <ul id={`${id}-list`} role="listbox" aria-label={t("picker.results")} className="max-h-56 overflow-y-auto rounded-md border bg-card" data-testid="picker-results">
          {state.kind === "loading" ? <li className="p-2 text-xs text-muted-foreground" role="presentation">{t("picker.loading")}</li> : null}
          {state.kind === "error" ? <li className="p-2 text-xs text-destructive" role="presentation">{t("picker.error")}</li> : null}
          {state.kind === "ready" && products.length === 0 ? <li className="p-2 text-xs text-muted-foreground" role="presentation">{t("picker.none")}</li> : null}
          {products.map((p, i) => {
            const already = picked.includes(p.id);
            return (
              <li key={p.id} id={`${id}-o-${i}`} role="option" aria-selected={i === active} aria-disabled={already || undefined} className={`flex min-h-8 cursor-pointer items-center gap-2 px-2.5 py-1 text-sm max-md:min-h-11 ${i === active ? "bg-muted" : ""} ${already ? "opacity-50" : ""}`} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                {p.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a tiny product thumbnail
                  <img src={p.imageUrl} alt="" className="size-8 rounded object-cover" />
                ) : null}
                <span className="flex-1 truncate">{p.name}</span>
                {already ? <span className="text-xs text-muted-foreground">{t("picker.picked")}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <ListItemEditor sectionKey={sectionKey} spec={spec} titleOf={(it) => (it.productId ? nameOf(it.productId) : t("picker.unknown"))} renderBody={({ item }) => <p className="text-sm">{item.productId ? nameOf(item.productId) : t("picker.unknown")}</p>} />
    </div>
  );
}
