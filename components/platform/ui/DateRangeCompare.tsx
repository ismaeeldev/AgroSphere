"use client";

import { useId } from "react";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { FilterField } from "@/components/shared/FilterBar";
import { resolveRange, type CompareMode, type RangePreset, type ResolvedRange } from "./date-range";

const PRESETS: { value: RangePreset; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "mtd", label: "Month to date" },
  { value: "ytd", label: "Year to date" },
];
const COMPARE: { value: CompareMode; label: string }[] = [
  { value: "none", label: "No comparison" },
  { value: "previous", label: "Previous period" },
  { value: "year", label: "Same period last year" },
];

/** Date range with optional comparison, built from FilterField so it drops into the shared FilterBar. Controlled: the
 *  caller owns preset/compare (URL params in the pages) and receives the resolved ISO ranges on every change. */
export function DateRangeCompare({ preset, compare, onChange }: { preset: RangePreset; compare: CompareMode; onChange: (next: { preset: RangePreset; mode: CompareMode } & ResolvedRange) => void }) {
  const id = useId();
  const emit = (p: RangePreset, c: CompareMode) => onChange({ preset: p, mode: c, ...resolveRange(p, c) });
  return (
    <>
      <FilterField label="Date range" htmlFor={`${id}-range`} half>
        <NativeSelect id={`${id}-range`} value={preset} onChange={(e) => emit(e.target.value as RangePreset, compare)}>
          {PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </NativeSelect>
      </FilterField>
      <FilterField label="Compare to" htmlFor={`${id}-cmp`} half>
        <NativeSelect id={`${id}-cmp`} value={compare} onChange={(e) => emit(preset, e.target.value as CompareMode)}>
          {COMPARE.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </NativeSelect>
      </FilterField>
    </>
  );
}
