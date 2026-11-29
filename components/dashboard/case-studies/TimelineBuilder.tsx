"use client";

import { useRef } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FieldError } from "@/components/dashboard/ui/Field";
import { MAX_TIMELINE_ENTRIES, TEXT_LIMITS } from "@/lib/case-studies/shared";

// Module 9.2 (SRS 3.7.2) — the recovery timeline builder: a plain structured repeatable field
// group. Reordering uses framer-motion's Reorder (already a project dependency; no new package),
// PLUS Move up / Move down buttons so the whole component is operable by keyboard alone, not
// drag-only. The 60-entry cap is enforced in the add handler itself (the button disables and
// handleAdd refuses), independent of the server-side rejection.

export interface TimelineDraftEntry {
  /** Client-only stable identity so drag reordering and React keys never depend on array index. */
  key: string;
  day: number | "";
  title: string;
  description: string;
}

let keyCounter = 0;
export function newTimelineKey(): string {
  keyCounter += 1;
  return `tl-${Date.now().toString(36)}-${keyCounter}`;
}

interface TimelineBuilderProps {
  entries: TimelineDraftEntry[];
  onChange: (next: TimelineDraftEntry[]) => void;
  /** Entry key -> inline error text, shown beneath that entry. */
  errors?: Record<string, string>;
}

function EntryRow({
  entry,
  index,
  total,
  error,
  onPatch,
  onRemove,
  onMove,
}: {
  entry: TimelineDraftEntry;
  index: number;
  total: number;
  error?: string;
  onPatch: (patch: Partial<TimelineDraftEntry>) => void;
  onRemove: () => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const controls = useDragControls();
  const n = index + 1;
  return (
    <Reorder.Item
      value={entry}
      dragListener={false}
      dragControls={controls}
      className="list-none"
      transition={{ duration: 0.15 }}
    >
      <Card className="relative gap-0 rounded-xl border border-border/80 bg-card/90 p-3.5 shadow-2xs ring-0 transition-all duration-150 hover:border-border hover:shadow-xs motion-reduce:transition-none" data-testid="timeline-entry">
        <div className="flex items-start gap-2.5">
          <div className="flex shrink-0 flex-col items-center gap-1 rounded-lg border border-border/60 bg-muted/30 p-0.5">
            <button
              type="button"
              aria-label={`Drag to reorder entry ${n}`}
              onPointerDown={(e) => {
                e.preventDefault();
                controls.start(e);
              }}
              className="flex h-8 max-md:min-h-11 w-8 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:cursor-grabbing motion-reduce:transition-none"
            >
              <GripVertical className="h-4 w-4" aria-hidden="true" />
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move entry ${n} up`}
              disabled={index === 0}
              onClick={() => onMove(-1)}
              className="max-md:size-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Move entry ${n} down`}
              disabled={index === total - 1}
              onClick={() => onMove(1)}
              className="max-md:size-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>

          <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[6.5rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor={`${entry.key}-day`}>Day</Label>
              <Input
                id={`${entry.key}-day`}
                type="number"
                inputMode="numeric"
                min={0}
                max={3650}
                step={1}
                value={entry.day}
                onChange={(e) => onPatch({ day: e.target.value === "" ? "" : Number(e.target.value) })}
                aria-invalid={error ? true : undefined}
                className="font-mono text-sm font-semibold tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${entry.key}-title`}>Title</Label>
              <Input
                id={`${entry.key}-title`}
                value={entry.title}
                maxLength={TEXT_LIMITS.timelineTitle}
                placeholder="e.g. Soil treated"
                onChange={(e) => onPatch({ title: e.target.value })}
                aria-invalid={error ? true : undefined}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${entry.key}-desc`}>Description</Label>
              <Textarea
                id={`${entry.key}-desc`}
                value={entry.description}
                maxLength={TEXT_LIMITS.timelineDescription}
                rows={2}
                placeholder="What happened on this day?"
                onChange={(e) => onPatch({ description: e.target.value })}
              />
            </div>
            <FieldError className="sm:col-span-2">{error}</FieldError>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove entry ${n}`}
            onClick={onRemove}
            className="shrink-0 max-md:size-11 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </Card>
    </Reorder.Item>
  );
}

export function TimelineBuilder({ entries, onChange, errors = {} }: TimelineBuilderProps) {
  const atCap = entries.length >= MAX_TIMELINE_ENTRIES;
  const listRef = useRef<HTMLOListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const handleAdd = () => {
    // The cap is enforced HERE, not only by the disabled attribute (a programmatic click or a
    // stale render can still reach this handler).
    if (entries.length >= MAX_TIMELINE_ENTRIES) return;
    const lastDay = entries.length ? entries[entries.length - 1].day : "";
    const nextDay = typeof lastDay === "number" ? lastDay + 1 : entries.length === 0 ? 1 : "";
    onChange([...entries, { key: newTimelineKey(), day: nextDay, title: "", description: "" }]);
    requestAnimationFrame(() => {
      const items = listRef.current?.querySelectorAll<HTMLInputElement>('input[id$="-title"]');
      items?.[items.length - 1]?.focus();
    });
  };

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= entries.length) return;
    const next = entries.slice();
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <section aria-labelledby="timeline-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="timeline-heading" className="text-base font-semibold">
            Recovery timeline
          </h2>
          <p className="text-sm text-muted-foreground">Optional. Add the key days of the recovery, in the order farmers should read them.</p>
        </div>
        <span className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 font-mono text-xs font-semibold text-muted-foreground tabular-nums" aria-live="polite">
          {entries.length} / {MAX_TIMELINE_ENTRIES}
        </span>
      </div>

      {entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">No timeline entries yet.</p>
      ) : (
        <Reorder.Group
          as="ol"
          ref={listRef}
          axis="y"
          values={entries}
          onReorder={onChange}
          className="space-y-3"
          aria-label="Timeline entries"
        >
          {entries.map((entry, i) => (
            <EntryRow
              key={entry.key}
              entry={entry}
              index={i}
              total={entries.length}
              error={errors[entry.key]}
              onPatch={(patch) => onChange(entries.map((e) => (e.key === entry.key ? { ...e, ...patch } : e)))}
              onRemove={() => {
                onChange(entries.filter((e) => e.key !== entry.key));
                // The removed row's button unmounts: hand focus to the next row's title (or the previous, or Add Day).
                requestAnimationFrame(() => {
                  const titles = listRef.current?.querySelectorAll<HTMLInputElement>('input[id$="-title"]');
                  const target = titles?.[Math.min(i, (titles?.length ?? 0) - 1)];
                  (target ?? addRef.current)?.focus();
                });
              }}
              onMove={(d) => move(i, d)}
            />
          ))}
        </Reorder.Group>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          ref={addRef}
          onClick={handleAdd}
          disabled={atCap}
          className={cn("rounded-xl border-border/80 shadow-2xs transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none", atCap && "opacity-50 cursor-not-allowed")}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add Day
        </Button>
        {atCap && (
          <p role="status" className="text-sm font-medium text-destructive">
            Maximum {MAX_TIMELINE_ENTRIES} entries reached
          </p>
        )}
      </div>
    </section>
  );
}
