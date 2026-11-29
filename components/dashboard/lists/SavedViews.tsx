"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bookmark, Check, Link2, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface ViewPreset {
  name: string;
  /** Query string without "?" (e.g. "view=oversold" or "status=shipped&sort=total&dir=desc"). */
  query: string;
}
interface SavedView extends ViewPreset { id: string }

const PREFIX = "agro.views.";
const MAX_VIEWS = 12;

/** Canonical form for comparing two query strings: page dropped, keys sorted. */
export function canonicalQuery(query: string): string {
  const p = new URLSearchParams(query);
  p.delete("page");
  p.sort();
  return p.toString();
}

function readViews(key: string): SavedView[] {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is SavedView => !!v && typeof v.id === "string" && typeof v.name === "string" && typeof v.query === "string").slice(0, MAX_VIEWS);
  } catch {
    return [];
  }
}

/**
 * Saved views for a list. A view IS a URL query (filters, sort, page size), so applying one just rewrites the address
 * and the page follows; "Copy link" shares the same state with a colleague. Named views live in this browser's
 * localStorage (per list); `presets` are built-in quick views. Everything degrades to presets-only without storage.
 */
export function SavedViews({ storageKey, presets = [], apply, className }: { storageKey: string; presets?: ViewPreset[]; apply: (query: string) => void; className?: string }) {
  const sp = useSearchParams();
  const current = useMemo(() => canonicalQuery(sp?.toString() ?? ""), [sp]);
  const [views, setViews] = useState<SavedView[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const nameId = useId();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount storage read (SSR must render the default)
    setViews(readViews(storageKey));
  }, [storageKey]);

  const persist = useCallback(
    (next: SavedView[]) => {
      setViews(next);
      try { window.localStorage.setItem(PREFIX + storageKey, JSON.stringify(next)); } catch { /* storage unavailable: views last for this session only */ }
    },
    [storageKey],
  );

  const all = [...presets.map((p) => ({ ...p, id: `preset:${p.name}`, preset: true })), ...views.map((v) => ({ ...v, preset: false }))];
  const active = all.find((v) => canonicalQuery(v.query) === current);
  const trimmed = name.trim();
  const canSave = current !== "" && trimmed.length > 0 && !all.some((v) => canonicalQuery(v.query) === current);

  const save = () => {
    if (!canSave) return;
    const existing = views.find((v) => v.name.toLowerCase() === trimmed.toLowerCase());
    const entry: SavedView = { id: existing?.id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: trimmed.slice(0, 40), query: current };
    persist(existing ? views.map((v) => (v.id === existing.id ? entry : v)) : [entry, ...views].slice(0, MAX_VIEWS));
    setName("");
    toast.success(`Saved view "${entry.name}"`);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link to this view copied");
    } catch {
      toast.error("Couldn't copy the link. Copy it from the address bar.");
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg border border-border/80 bg-background/80 px-3 text-xs font-medium text-muted-foreground shadow-xs outline-none transition-all duration-150 hover:border-foreground/30 hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:text-foreground data-popup-open:border-primary-ink/50 motion-reduce:transition-none sm:min-h-8",
          active && "border-primary-ink/40 text-foreground bg-primary/5",
          className,
        )}
      >
        <Bookmark className={cn("size-3.5 shrink-0", active && "fill-primary-ink/20 text-primary-ink")} aria-hidden="true" />
        <span className="truncate">{active ? active.name : "Views"}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="max-h-72 overflow-y-auto p-1.5" role="group" aria-label="Saved views">
          {all.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No saved views yet. Set some filters, then name the view below.</p>}
          {presets.length > 0 && <p className="px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Quick views</p>}
          {all.filter((v) => v.preset).map((v) => <ViewRow key={v.id} name={v.name} on={canonicalQuery(v.query) === current} onApply={() => { apply(v.query); setOpen(false); }} />)}
          {views.length > 0 && <p className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Your views</p>}
          {views.map((v) => (
            <ViewRow key={v.id} name={v.name} on={canonicalQuery(v.query) === current} onApply={() => { apply(v.query); setOpen(false); }} onDelete={() => persist(views.filter((x) => x.id !== v.id))} />
          ))}
        </div>
        <form
          className="flex flex-col gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label htmlFor={nameId} className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Save current filters as</label>
          <div className="flex gap-2">
            <Input id={nameId} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Big orders this month" className="min-h-11 sm:min-h-9" />
            <Button type="submit" disabled={!canSave} className="min-h-11 sm:min-h-9">Save</Button>
          </div>
          {current === "" && <p className="text-xs text-muted-foreground">Apply a filter or sort first.</p>}
          {current !== "" && !canSave && trimmed.length > 0 && <p className="text-xs text-muted-foreground">These filters are already a saved view.</p>}
          <button type="button" onClick={copyLink} className="mt-1 inline-flex min-h-11 items-center gap-1.5 self-start rounded-md text-xs font-medium text-primary-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8">
            <Link2 className="size-3.5" aria-hidden="true" />
            Copy link to this view
          </button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function ViewRow({ name, on, onApply, onDelete }: { name: string; on: boolean; onApply: () => void; onDelete?: () => void }) {
  return (
    <div className="group/view flex items-center gap-1 rounded-md hover:bg-muted">
      <button type="button" onClick={onApply} aria-pressed={on} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9">
        <Check className={cn("size-3.5 shrink-0 text-primary-ink", on ? "opacity-100" : "opacity-0")} aria-hidden="true" />
        <span className="truncate">{name}</span>
      </button>
      {onDelete && (
        <button type="button" onClick={onDelete} aria-label={`Delete view ${name}`} className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring sm:size-9">
          <Trash2 className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
