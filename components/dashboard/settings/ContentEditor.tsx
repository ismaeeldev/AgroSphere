"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { ChevronDown, ChevronUp, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import {
  PAGE_KEYS,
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
  if (section.draft) return <Badge className="bg-warning/20 text-warning">Draft pending</Badge>;
  if (section.live || section.fallback) return <Badge className="bg-success/20 text-success">Published</Badge>;
  return <Badge variant="outline" className="text-muted-foreground">{spec.live ? "Published" : "Not published"}</Badge>;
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
  update: (fn: (s: SectionEditorDTO) => SectionEditorDTO) => void;
}) {
  const controls = useDragControls();
  const [open, setOpen] = useState(false);
  const [formEpoch, setFormEpoch] = useState(0);

  return (
    <Reorder.Item value={spec.key} dragListener={false} dragControls={controls} onDragEnd={onDragEnd} className="list-none">
      <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border bg-card">
        <div className="flex items-center gap-2 p-3">
          <button
            type="button"
            aria-label={`Drag to reorder ${spec.label}`}
            disabled={!canReorder}
            onPointerDown={(e) => canReorder && controls.start(e)}
            className={cn("touch-none rounded-md p-1 text-muted-foreground outline-none enabled:cursor-grab enabled:active:cursor-grabbing disabled:opacity-40", FOCUS_RING)}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
          <div className="flex shrink-0 flex-col">
            <button
              type="button"
              aria-label={`Move ${spec.label} up`}
              disabled={!canReorder || index === 0}
              onClick={() => onMove(-1)}
              className={cn("rounded-sm text-muted-foreground outline-none enabled:hover:text-foreground disabled:opacity-30", FOCUS_RING)}
            >
              <ChevronUp className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Move ${spec.label} down`}
              disabled={!canReorder || index === total - 1}
              onClick={() => onMove(1)}
              className={cn("rounded-sm text-muted-foreground outline-none enabled:hover:text-foreground disabled:opacity-30", FOCUS_RING)}
            >
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </button>
          </div>
          <CollapsibleTrigger className={cn("group flex min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none", FOCUS_RING)}>
            <span className="truncate text-sm font-medium">{spec.label}</span>
            <StatusBadge section={section} spec={spec} />
            <span className="hidden truncate text-xs text-muted-foreground md:inline">{spec.description}</span>
            <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-data-[panel-open]:rotate-180" aria-hidden="true" />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          {open || formEpoch > 0 ? (
            <SectionForm
              key={`${section.live?.id ?? "none"}:${formEpoch}`}
              pageKey={pageKey}
              spec={spec}
              section={section}
              iconNames={iconNames}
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
  const persistChainRef = useRef<Promise<void>>(Promise.resolve());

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
    // Initial/page-change fetch: the effect only subscribes to the server, setState happens after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(pageKey);
  }, [pageKey, load]);

  const inventory = SECTION_INVENTORY[pageKey];
  const canReorder = !!data && data.sections.every((sec) => sec.live !== null || sec.draft !== null);

  // Serialized: rapid move clicks / drags must reach the server in the order they were made.
  function persistOrder(): Promise<void> {
    const run = persistChainRef.current.then(() => persistOrderNow());
    persistChainRef.current = run.catch(() => undefined);
    return run;
  }

  async function persistOrderNow() {
    const next = orderRef.current;
    if (next.join("|") === savedOrderRef.current) return; // drag ended where it started
    const res = await cmsRequest<{ ok: true }>("/api/dashboard/settings/content/order", "PUT", { pageKey, order: next });
    if (!res.ok) {
      toast.error(res.error.message);
      void load(pageKey, true);
      return;
    }
    savedOrderRef.current = next.join("|");
    toast.success("Order saved. It is live on your storefront now.");
    void load(pageKey, true);
  }

  function move(i: number, dir: -1 | 1) {
    const next = [...orderRef.current];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    orderRef.current = next;
    setOrder(next);
    void persistOrder();
  }

  const sectionsByKey = new Map((data?.sections ?? []).map((s) => [s.sectionKey, s]));

  return (
    <div className="space-y-5">
      <div className="max-w-xs space-y-1.5">
        <Label htmlFor="content-page">Page</Label>
        <Select value={pageKey} onValueChange={(v) => v && setPageKey(v as PageKey)} items={PAGE_KEYS.map((k) => ({ value: k, label: PAGE_LABELS[k] }))}>
          <SelectTrigger id="content-page" className={cn("w-full", FOCUS_RING)}>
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

      {!inventory[0].live && (
        <p className="max-w-2xl rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          These sections are set up in advance. They go live on the {PAGE_LABELS[pageKey]} page when that page is released to storefronts.
        </p>
      )}

      {state === "loading" && (
        <div className="space-y-2" role="status" aria-label="Loading sections">
          {inventory.map((s) => (
            <Skeleton key={s.key} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      )}

      {state === "error" && (
        <div className="flex items-center gap-3 rounded-lg border border-destructive/40 p-4 text-sm" role="alert">
          <span>Couldn&apos;t load this page&apos;s sections.</span>
          <Button size="sm" variant="outline" onClick={() => void load(pageKey)} className={FOCUS_RING}>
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
