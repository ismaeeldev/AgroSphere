"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
  SETTINGS_PAGE_KEYS,
  PAGE_LABELS,
  SECTION_INVENTORY,
  type PageEditorDTO,
  type PageKey,
  type SectionEditorDTO,
  type SectionSpec,
  type VersionDTO,
} from "@/lib/cms/shared";
import { SectionForm } from "./SectionForm";
import { FOCUS_RING, cmsRequest } from "./cms-client";

function StatusBadge({ section, spec }: { section: SectionEditorDTO; spec: SectionSpec }) {
  if (section.draft) return <Badge className="rounded-full border border-warning/30 bg-warning/15 px-2.5 py-0.5 text-xs font-semibold text-warning-ink shadow-2xs">Draft pending</Badge>;
  if (section.live) return <Badge className="rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success-ink shadow-2xs">Published</Badge>;
  // Default (template) copy: only really on the storefront when the page itself is live. It is NOT something the owner has published.
  return <Badge variant="outline" className="rounded-full border-border/70 bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{section.fallback && spec.live ? "Default copy" : "Not published"}</Badge>;
}

function SectionCard({
  pageKey,
  spec,
  section,
  index,
  total,
  canReorder,
  iconNames,
  onMove,
  onDragEnd,
  onDirtyChange,
  update,
}: {
  pageKey: PageKey;
  spec: SectionSpec;
  section: SectionEditorDTO;
  index: number;
  total: number;
  canReorder: boolean;
  iconNames: string[];
  onMove: (dir: -1 | 1) => void;
  onDragEnd: () => void;
  onDirtyChange: (key: string, dirty: boolean) => void;
  update: (fn: (s: SectionEditorDTO) => SectionEditorDTO) => void;
}) {
  const controls = useDragControls();
  const [open, setOpen] = useState(false);
  // Once opened, the form STAYS mounted (hidden) when the card is collapsed, so typed-but-unsaved edits are not thrown away by tidying up.
  const [everOpened, setEverOpened] = useState(false);
  const [formEpoch, setFormEpoch] = useState(0);

  return (
    <Reorder.Item value={spec.key} dragListener={false} dragControls={controls} onDragEnd={onDragEnd} className="list-none">
      <Collapsible open={open} onOpenChange={(o) => { setOpen(o); if (o) setEverOpened(true); }} className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs transition-all duration-150 hover:border-border hover:shadow-sm motion-reduce:transition-none">
        <div className={cn("flex items-center gap-2 p-3.5 transition-colors duration-150 motion-reduce:transition-none", open && "border-b border-border/60 bg-muted/15")}>
          <button
            type="button"
            aria-label={`Drag to reorder ${spec.label}`}
            tabIndex={-1}
            disabled={!canReorder}
            onPointerDown={(e) => canReorder && controls.start(e)}
            className={cn("touch-none rounded-md p-1 text-muted-foreground outline-none transition-colors duration-150 enabled:cursor-grab enabled:hover:bg-muted enabled:hover:text-foreground enabled:active:cursor-grabbing disabled:opacity-40 motion-reduce:transition-none", FOCUS_RING)}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              aria-label={`Move ${spec.label} up`}
              aria-disabled={!canReorder || index === 0}
              onClick={() => { if (canReorder && index > 0) onMove(-1); }}
              className={cn("flex size-11 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 enabled:hover:bg-muted enabled:hover:text-foreground disabled:opacity-30 md:size-8 motion-reduce:transition-none", FOCUS_RING)}
            >
              <ChevronUp className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Move ${spec.label} down`}
              aria-disabled={!canReorder || index === total - 1}
              onClick={() => { if (canReorder && index < total - 1) onMove(1); }}
              className={cn("flex size-11 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 enabled:hover:bg-muted enabled:hover:text-foreground disabled:opacity-30 md:size-8 motion-reduce:transition-none", FOCUS_RING)}
            >
              <ChevronDown className="size-4" aria-hidden="true" />
            </button>
          </div>
          <CollapsibleTrigger className={cn("group flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md text-left outline-none sm:flex-nowrap", FOCUS_RING)}>
            <span className="min-w-0 text-sm font-semibold text-foreground max-sm:basis-[calc(100%-1.75rem)] sm:truncate">{spec.label}</span>
            <StatusBadge section={section} spec={spec} />
            <span className="hidden truncate text-xs text-muted-foreground xl:inline">{spec.description}</span>
            <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[panel-open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent keepMounted>
          {open || everOpened || formEpoch > 0 ? (
            <SectionForm
              key={`${section.live?.id ?? "none"}:${formEpoch}`}
              pageKey={pageKey}
              spec={spec}
              section={section}
              iconNames={iconNames}
              onDirtyChange={(d) => onDirtyChange(spec.key, d)}
              onDraftSaved={(draft) => update((s) => ({ ...s, draft }))}
              onPublished={(live) =>
                update((s) => ({
                  ...s,
                  live,
                  draft: null,
                  history: s.live?.publishedAt ? [{ id: s.live.id, publishedAt: s.live.publishedAt }, ...s.history] : s.history,
                }))
              }
              onReverted={(draft) => {
                update((s) => ({ ...s, draft }));
                setFormEpoch((n) => n + 1);
              }}
            />
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    </Reorder.Item>
  );
}

export function ContentEditor({ iconNames }: { iconNames: string[] }) {
  const [pageKey, setPageKey] = useState<PageKey>("home");
  const [data, setData] = useState<PageEditorDTO | null>(null);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [order, setOrder] = useState<string[]>([]);
  const orderRef = useRef<string[]>([]);
  const savedOrderRef = useRef<string>("");
  const loadSeqRef = useRef(0);
  const pageKeyRef = useRef<PageKey>("home");
  const persistChainRef = useRef<Promise<void>>(Promise.resolve());
  // Sections with typed-but-unsaved edits (reported by each open SectionForm), so a page switch can warn before it throws them away.
  const dirtyRef = useRef<Set<string>>(new Set());
  const [announce, setAnnounce] = useState("");
  const onDirtyChange = useCallback((key: string, d: boolean) => { if (d) dirtyRef.current.add(key); else dirtyRef.current.delete(key); }, []);

  const load = useCallback(async (page: PageKey, silent = false) => {
    const seq = ++loadSeqRef.current;
    if (!silent) setState("loading");
    const res = await cmsRequest<PageEditorDTO>(`/api/dashboard/settings/content?page=${page}`, "GET");
    if (seq !== loadSeqRef.current) return; // a newer load (page switch / later reorder) supersedes this response
    if (!res.ok) {
      if (silent) return;
      setState("error");
      return;
    }
    setData(res.data);
    const keys = res.data.sections.map((s) => s.sectionKey);
    setOrder(keys);
    orderRef.current = keys;
    savedOrderRef.current = keys.join("|");
    setState("ready");
  }, []);

  useEffect(() => {
    pageKeyRef.current = pageKey;
    // Initial/page-change fetch: the effect only subscribes to the server, setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(pageKey);
  }, [pageKey, load]);

  const inventory = SECTION_INVENTORY[pageKey];
  const canReorder = !!data && data.sections.every((sec) => sec.live !== null || sec.draft !== null);

  // Serialized: rapid move clicks / drags must reach the server in the order they were made.
  function persistOrder(): Promise<void> {
    const page = pageKey;
    const run = persistChainRef.current.then(() => persistOrderNow(page));
    persistChainRef.current = run.catch(() => undefined);
    return run;
  }

  async function persistOrderNow(page: PageKey) {
    if (page !== pageKeyRef.current) return; // user switched page; orderRef now holds another page's keys
    const next = orderRef.current;
    if (next.join("|") === savedOrderRef.current) return; // drag ended where it started
    const res = await cmsRequest<{ ok: true }>("/api/dashboard/settings/content/order", "PUT", { pageKey: page, order: next });
    if (!res.ok) {
      toast.error(res.error.message);
      if (page === pageKeyRef.current) void load(page, true);
      return;
    }
    savedOrderRef.current = next.join("|");
    toast.success("Order saved. It is live on your storefront now.");
    if (page === pageKeyRef.current) void load(page, true);
  }

  function move(i: number, dir: -1 | 1) {
    const next = [...orderRef.current];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    orderRef.current = next;
    setOrder(next);
    const label = inventory.find((s) => s.key === next[j])?.label ?? "Section";
    setAnnounce(`${label} moved to position ${j + 1} of ${next.length}`);
    void persistOrder();
  }

  const sectionsByKey = new Map((data?.sections ?? []).map((s) => [s.sectionKey, s]));

  return (
    <div className="space-y-5">
      <p role="status" aria-live="polite" className="sr-only">{announce}</p>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card/70 p-3.5 shadow-2xs backdrop-blur-xs">
        <div className="w-full max-w-xs space-y-1.5">
          <Label htmlFor="content-page" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Page</Label>
          <Select value={pageKey} onValueChange={(v) => {
            if (!v || v === pageKey) return;
            if (dirtyRef.current.size > 0 && !window.confirm("You have unsaved edits on this page. Switch page and discard them?")) return;
            dirtyRef.current.clear();
            setPageKey(v as PageKey);
          }} items={SETTINGS_PAGE_KEYS.map((k) => ({ value: k, label: PAGE_LABELS[k] }))}>
            <SelectTrigger id="content-page" className={cn("w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl border-border/80 shadow-xl backdrop-blur-md">
              {SETTINGS_PAGE_KEYS.map((k) => (
                <SelectItem key={k} value={k}>
                  {PAGE_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {!inventory[0].live && (
        <p className="max-w-2xl rounded-xl border border-border/80 bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground shadow-2xs">
          These sections are set up in advance. They go live on the {PAGE_LABELS[pageKey]} page when that page is released to storefronts.
        </p>
      )}

      {state === "loading" && (
        <div className="space-y-2.5" role="status" aria-label="Loading sections">
          {inventory.map((s) => (
            <Skeleton key={s.key} className="h-16 w-full rounded-2xl" />
          ))}
        </div>
      )}

      {state === "error" && (
        <div className="flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm" role="alert">
          <span>Couldn&apos;t load this page&apos;s sections.</span>
          <Button size="sm" variant="outline" onClick={() => void load(pageKey)} className={cn("rounded-lg border-border/80", FOCUS_RING)}>
            Try again
          </Button>
        </div>
      )}

      {state === "ready" && data && (
        <>
          <Reorder.Group
            axis="y"
            values={order}
            onReorder={(next) => {
              orderRef.current = next;
              setOrder(next);
            }}
            className="space-y-2"
            aria-label={`${PAGE_LABELS[pageKey]} sections`}
          >
            {order.map((key, i) => {
              const spec = inventory.find((s) => s.key === key);
              const section = sectionsByKey.get(key);
              if (!spec || !section) return null;
              return (
                <SectionCard
                  key={key}
                  pageKey={pageKey}
                  spec={spec}
                  section={section}
                  index={i}
                  total={order.length}
                  canReorder={canReorder && order.length > 1}
                  iconNames={iconNames}
                  onMove={(dir) => move(i, dir)}
                  onDragEnd={() => void persistOrder()}
                  onDirtyChange={onDirtyChange}
                  update={(fn) => setData((d) => (d ? { ...d, sections: d.sections.map((s) => (s.sectionKey === key ? fn(s) : s)) } : d))}
                />
              );
            })}
          </Reorder.Group>
          <p className="max-w-2xl text-xs text-muted-foreground">
            {canReorder || order.length <= 1
              ? "Reordering takes effect on your storefront immediately. Content edits stay as drafts until you publish them."
              : "Publish content for every section on this page before reordering it. Content edits stay as drafts until you publish them."}
            {pageKey === "home" && " Product categories and the product grid are live catalog blocks with a fixed place on the page, so they are not listed here."}
          </p>
        </>
      )}
    </div>
  );
}

export type { VersionDTO };
