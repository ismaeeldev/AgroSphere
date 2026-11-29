"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { toast } from "@/lib/toast";
import { api, failToast } from "./api";

export const SEEDS_NOTICE = "Changes here affect only NEWLY onboarded tenants. Existing tenants are unaffected unless they haven't customized a given section — see seed versioning.";
const slug = (v: string) => v.replace(/[^a-zA-Z0-9_-]+/g, "-"); // ids must not contain spaces or punctuation
type Ov = Record<string, Record<string, string>>;
interface Data {
  seedVersion: number;
  sections: Ov;
  catalog: { categories?: Ov; products?: Ov };
  defaults: { sections: Record<string, { headline: string; subheadline: string }>; categories: { name: string; description: string }[]; products: { sku: string; name: string; description: string; price: string; stock: number }[] };
}

export function seedStatusBadge(overridden: boolean) {
  return overridden ? (
    <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-medium text-foreground">Overridden</span>
  ) : (
    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-foreground">Built-in default</span>
  );
}

export function countOverrides(o: Ov): number {
  return Object.values(o).filter((v) => Object.keys(v).length > 0).length;
}

export function SeedsClient() {
  const [data, setData] = useState<Data | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [sections, setSections] = useState<Ov>({});
  const [cats, setCats] = useState<Ov>({});
  const [prods, setProds] = useState<Ov>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    const r = await api<Data>("/api/super-admin/settings/seeds", "GET");
    if (!r.ok) return setState("error");
    setData(r.data);
    setSections(r.data.sections ?? {});
    setCats(r.data.catalog?.categories ?? {});
    setProds(r.data.catalog?.products ?? {});
    setDirty(false);
    setState("ready");
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const upd = (setter: React.Dispatch<React.SetStateAction<Ov>>, key: string, field: string, value: string, def: string) => {
    setter((cur) => {
      const next = { ...cur, [key]: { ...(cur[key] ?? {}) } };
      if (value === "" || value === def) delete next[key][field];
      else next[key][field] = value;
      if (Object.keys(next[key]).length === 0) delete next[key];
      return next;
    });
    setDirty(true);
  };

  async function save() {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const toNum = (o: Ov): Ov => o;
    const products = Object.fromEntries(Object.entries(toNum(prods)).map(([k, v]) => [k, { ...v, ...(v.stock !== undefined ? { stock: Number(v.stock) } : {}) }]));
    const r = await api<{ seedVersion: number }>("/api/super-admin/settings/seeds", "PUT", { sections, catalog: { categories: cats, products } });
    setBusy(false);
    if (r.ok) {
      setMsg({ ok: true, text: `Saved. Seed version is now ${r.data.seedVersion}.` });
      toast.success(`Seed version ${r.data.seedVersion} saved. New tenants use it.`);
      void load();
    } else { setMsg({ ok: false, text: r.message }); failToast(r); }
  }

  if (state === "loading")
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <ShimmeringSkeleton className="h-20 w-full rounded-xl" />
        <ShimmeringSkeleton className="h-11 w-64 rounded-lg" />
        <ShimmeringSkeleton className="h-36 w-full rounded-xl" />
        <ShimmeringSkeleton className="h-36 w-full rounded-xl" />
        <ShimmeringSkeleton className="h-36 w-full rounded-xl" />
      </div>
    );
  if (state === "error" || !data)
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-destructive" role="alert">
        Could not load the content seeds.
        <Button variant="outline" className="min-h-11" onClick={() => void load()}>Retry</Button>
      </div>
    );

  const head = (title: string, key: string, ov: Ov, setter: React.Dispatch<React.SetStateAction<Ov>>, firstId: string, summary: string) => {
    const overridden = Object.keys(ov[key] ?? {}).length > 0;
    return (
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <span className="text-sm font-semibold capitalize">{title}</span>
        {seedStatusBadge(overridden)}
        <span className="text-xs text-muted-foreground">Default: {summary}</span>
        {overridden ? (
          <Button type="button" variant="outline" className="ml-auto min-h-11" onClick={() => { setter((cur) => { const n = { ...cur }; delete n[key]; return n; }); setDirty(true); }}>Reset to default</Button>
        ) : (
          <Button type="button" variant="outline" className="ml-auto min-h-11" onClick={() => document.getElementById(firstId)?.focus()}>Override</Button>
        )}
      </div>
    );
  };

  const field = (id: string, label: string, value: string, placeholder: string, onChange: (v: string) => void, type = "text") => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="min-h-11" />
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <AlertTitle>Seed version {data.seedVersion}</AlertTitle>
        <AlertDescription>{SEEDS_NOTICE}</AlertDescription>
      </Alert>
      <Tabs defaultValue="content">
        <TabsList>
          <TabsTrigger value="content" className="min-h-11 cursor-pointer">Home content</TabsTrigger>
          <TabsTrigger value="catalog" className="min-h-11 cursor-pointer">Starter catalog</TabsTrigger>
        </TabsList>
        <TabsContent value="content" className="mt-4 flex flex-col gap-5">
          <p className="text-sm text-muted-foreground">{countOverrides(sections) === 0 ? "No overrides saved: new tenants get the built-in home content. Empty fields use the default." : `${countOverrides(sections)} home section override(s) saved. Empty fields use the default.`}</p>
          {Object.entries(data.defaults.sections).map(([key, d]) => (
            <fieldset key={key} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
              <legend className="sr-only">{key.replace(/-/g, " ")}</legend>
              {head(key.replace(/-/g, " "), key, sections, setSections, `s-${key}-h`, d.headline)}
              {field(`s-${key}-h`, "Headline", sections[key]?.headline ?? "", d.headline, (v) => upd(setSections, key, "headline", v, d.headline))}
              {field(`s-${key}-s`, "Subheadline", sections[key]?.subheadline ?? "", d.subheadline, (v) => upd(setSections, key, "subheadline", v, d.subheadline))}
            </fieldset>
          ))}
        </TabsContent>
        <TabsContent value="catalog" className="mt-4 flex flex-col gap-5">
          <Alert>
            <AlertTitle>New tenants get: {data.defaults.categories.length} categories and {data.defaults.products.length} products</AlertTitle>
            <AlertDescription>
              {countOverrides(cats) + countOverrides(prods) === 0
                ? "No overrides are saved, which is correct: the built-in default catalog below is used as-is. Empty fields mean the default applies."
                : `${countOverrides(cats)} category and ${countOverrides(prods)} product overrides are saved on top of the built-in catalog below. Empty fields use the default.`}
            </AlertDescription>
          </Alert>
          {data.defaults.categories.map((c) => (
            <fieldset key={c.name} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
              <legend className="sr-only">Category: {c.name}</legend>
              {head(`Category: ${c.name}`, c.name, cats, setCats, `c-${slug(c.name)}-n`, c.description)}
              {field(`c-${slug(c.name)}-n`, "Name", cats[c.name]?.name ?? "", c.name, (v) => upd(setCats, c.name, "name", v, c.name))}
              {field(`c-${slug(c.name)}-d`, "Description", cats[c.name]?.description ?? "", c.description, (v) => upd(setCats, c.name, "description", v, c.description))}
            </fieldset>
          ))}
          {data.defaults.products.map((p) => (
            <fieldset key={p.sku} className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
              <legend className="sr-only">Product: {p.name}</legend>
              {head(`Product: ${p.name}`, p.sku, prods, setProds, `p-${slug(p.sku)}-n`, `${p.price} / stock ${p.stock}`)}
              {field(`p-${slug(p.sku)}-n`, "Name", prods[p.sku]?.name ?? "", p.name, (v) => upd(setProds, p.sku, "name", v, p.name))}
              {field(`p-${slug(p.sku)}-p`, "Price", prods[p.sku]?.price ?? "", p.price, (v) => upd(setProds, p.sku, "price", v, p.price))}
              {field(`p-${slug(p.sku)}-s`, "Stock", prods[p.sku]?.stock ?? "", String(p.stock), (v) => upd(setProds, p.sku, "stock", v, String(p.stock)), "number")}
              {field(`p-${slug(p.sku)}-d`, "Description", prods[p.sku]?.description ?? "", p.description, (v) => upd(setProds, p.sku, "description", v, p.description))}
            </fieldset>
          ))}
        </TabsContent>
      </Tabs>
      <div className="flex flex-wrap items-center gap-3">
        <Button className="min-h-11" disabled={busy || !dirty} onClick={() => void save()}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          Save new seed version
        </Button>
        <div role="status" aria-live="polite">
          {msg && <p className={msg.ok ? "text-sm" : "text-sm text-destructive"}>{msg.text}</p>}
        </div>
        {msg && !msg.ok && <Button variant="outline" className="min-h-11" onClick={() => void save()}>Retry</Button>}
      </div>
    </div>
  );
}
