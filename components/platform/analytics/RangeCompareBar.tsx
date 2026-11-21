"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DateRangeCompare } from "@/components/platform/ui/DateRangeCompare";
import type { CompareMode, RangePreset } from "@/components/platform/ui/date-range";

/** URL-driven range + comparison controls (?range=&cmp=) for the overview; the server re-renders the comparison section. */
export function RangeCompareBar({ preset, compare }: { preset: RangePreset; compare: CompareMode }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <DateRangeCompare
        preset={preset}
        compare={compare}
        onChange={(n) => {
          const q = new URLSearchParams(sp.toString());
          q.set("range", n.preset);
          q.set("cmp", n.mode);
          router.replace(`${path}?${q}`, { scroll: false });
        }}
      />
    </div>
  );
}
