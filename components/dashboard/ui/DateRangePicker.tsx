"use client";

import { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarRange, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  RANGE_PRESETS,
  comparisonRange,
  isValidDayKey,
  parseRangeParams,
  presetRange,
  type CompareMode,
  type RangePresetId,
} from "@/lib/dashboard/date-range";

export interface DateRangePickerProps {
  /** Tenant IANA timezone: presets and "today" are computed in it, never the browser's. */
  timeZone: string;
  /** Preset used when the URL has no (valid) range. */
  defaultPreset?: RangePresetId;
  /** Offer the comparison-period select. */
  withComparison?: boolean;
  /**
   * Lists: the range is optional. No ?from&to means "All time" (nothing is filtered), the preset select gains an
   * "All time" entry and a clear button appears once a range is set. Default false (dashboards always have a range).
   */
  optional?: boolean;
  /** Update the URL with history.replaceState (no server re-render) for client-fetched lists. Default: router.replace. */
  shallow?: boolean;
  /** Caption style: "filterbar" matches FilterField (small caps) when the picker sits inside a FilterBar. */
  captions?: "default" | "filterbar";
}

const COMPARE_LABEL: Record<CompareMode, string> = { none: "No comparison", previous: "Previous period", year: "Same dates last year" };

/**
 * URL-driven date range: ?from=YYYY-MM-DD&to=YYYY-MM-DD&compare=previous|year. Server pages read it with
 * parseRangeParams (same tenant tz), so the picker and the queries can never disagree about a boundary.
 */
export function DateRangePicker({ timeZone, defaultPreset = "30d", withComparison = true, optional = false, shallow = false, captions = "default" }: DateRangePickerProps) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  // `now` is captured once per mount so SSR and hydration agree on the preset boundaries.
  const [now] = useState(() => new Date());
  const parsed = useMemo(() => parseRangeParams(new URLSearchParams(sp.toString()), now, timeZone, defaultPreset), [sp, now, timeZone, defaultPreset]);
  const { compare } = parsed;
  // Optional mode: a URL without a valid range is "All time" (empty fields), not the default preset.
  const hasRange = !optional || (isValidDayKey(sp.get("from")) && isValidDayKey(sp.get("to")));
  const range = hasRange ? parsed.range : { from: "", to: "" };
  const matched = !hasRange ? "all" : RANGE_PRESETS.find((p) => { const r = presetRange(p.id, now, timeZone); return r.from === range.from && r.to === range.to; })?.id ?? "custom";
  const cmp = hasRange ? comparisonRange(range, compare) : null;
  const fb = captions === "filterbar";
  // In a FilterBar: same caption rhythm as FilterField (gap-1.5), preset on its own row and From/To side by side on phones.
  const field = cn("grid", fb ? "gap-1.5" : "gap-1");
  const dateField = cn(field, fb && "w-[calc(50%-0.25rem)] sm:w-auto");
  const cap = captions === "filterbar" ? "text-[11px] font-medium uppercase leading-none tracking-[0.06em] text-muted-foreground" : "text-xs text-muted-foreground";

  const commitQuery = useCallback((q: URLSearchParams) => {
    const qs = q.toString();
    const href = qs ? `${pathname}?${qs}` : pathname;
    if (shallow) window.history.replaceState(null, "", href);
    else router.replace(href, { scroll: false });
  }, [pathname, router, shallow]);

  const push = useCallback((next: { from: string; to: string; compare: CompareMode }) => {
    const q = new URLSearchParams(sp.toString());
    q.set("from", next.from); q.set("to", next.to);
    if (next.compare === "none") q.delete("compare"); else q.set("compare", next.compare);
    q.delete("page");
    commitQuery(q);
  }, [sp, commitQuery]);

  const clearRange = () => {
    const q = new URLSearchParams(sp.toString());
    q.delete("from"); q.delete("to"); q.delete("compare"); q.delete("page");
    commitQuery(q);
  };

  const onDate = (field: "from" | "to", value: string) => {
    if (!isValidDayKey(value)) return;
    const r = { ...range, [field]: value };
    if (!hasRange) { r.from = r.from || value; r.to = r.to || value; }
    if (r.from > r.to) { if (field === "from") r.to = value; else r.from = value; }
    push({ ...r, compare });
  };

  return (
    <div role="group" aria-label="Date range" className={cn("flex flex-wrap items-end gap-2", fb && "w-full sm:w-auto")}>
      <div className={cn(field, fb && "w-full sm:w-auto")}>
        <Label htmlFor="drp-preset" className={cap}>Period</Label>
        <NativeSelect
          id="drp-preset"
          value={matched}
          onChange={(e) => { if (e.target.value === "all") clearRange(); else if (e.target.value !== "custom") push({ ...presetRange(e.target.value as RangePresetId, now, timeZone), compare }); }}
        >
          {optional && <option value="all">All time</option>}
          {matched === "custom" && <option value="custom">Custom range</option>}
          {RANGE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </NativeSelect>
      </div>
      <div className={dateField}>
        <Label htmlFor="drp-from" className={cap}>From</Label>
        <Input id="drp-from" type="date" value={range.from} max={range.to} onChange={(e) => onDate("from", e.target.value)} className="min-h-11 sm:min-h-9" />
      </div>
      <div className={dateField}>
        <Label htmlFor="drp-to" className={cap}>To</Label>
        <Input id="drp-to" type="date" value={range.to} min={range.from} onChange={(e) => onDate("to", e.target.value)} className="min-h-11 sm:min-h-9" />
      </div>
      {withComparison && (
        <div className="grid gap-1">
          <Label htmlFor="drp-compare" className={cap}>Compare to</Label>
          <NativeSelect id="drp-compare" value={compare} onChange={(e) => push({ ...range, compare: e.target.value as CompareMode })}>
            {(Object.keys(COMPARE_LABEL) as CompareMode[]).map((m) => <option key={m} value={m}>{COMPARE_LABEL[m]}</option>)}
          </NativeSelect>
        </div>
      )}
      {optional && hasRange && (
        <button type="button" onClick={clearRange} aria-label="Clear date range" className="inline-flex size-11 items-center justify-center self-end rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:size-9">
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
      {cmp && (
        <p className="inline-flex min-h-9 items-center gap-1.5 text-xs text-muted-foreground tabular-nums" aria-live="polite">
          <CalendarRange className="size-3.5" aria-hidden="true" />
          vs {cmp.from} to {cmp.to}
        </p>
      )}
    </div>
  );
}
