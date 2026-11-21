"use client";

import { useState } from "react";

// Module 10.2 - the before/after comparison hero. The pre-migration page's clip-path slider, now fed
// a live case study's images. A native <input type="range"> sits over the image, so mouse, touch AND
// keyboard (arrow keys / Home / End) all work; the focus ring is drawn on the wrapper.
export function BeforeAfterSlider({ before, after, label }: { before: string | null; after: string | null; label: string }) {
  const [pos, setPos] = useState(50);
  // Only one distinct image available (or both URLs identical): show it plainly, there is nothing to compare.
  if (!before || !after || before === after) {
    const only = before ?? after;
    return only ? (
      <div className="aspect-[16/10] overflow-hidden rounded-3xl border bg-muted">
        {/* eslint-disable-next-line @next/next/no-img-element -- remote tenant image */}
        <img src={only} alt={label} className="h-full w-full object-cover" />
      </div>
    ) : null;
  }
  return (
    <div className="relative aspect-[16/10] select-none overflow-hidden rounded-3xl border bg-muted shadow-lg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- remote tenant image */}
      <img src={after} alt={`After: ${label}`} fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote tenant image */}
        <img src={before} alt={`Before: ${label}`} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      </div>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-card shadow" style={{ left: `${pos}%` }}>
        <div className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-secondary/40 bg-card shadow-xl">
          <div className="flex gap-1">
            <div className="h-3 w-1 rounded-full bg-secondary" />
            <div className="h-3 w-1 rounded-full bg-secondary" />
          </div>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={pos}
        onChange={(e) => setPos(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
        aria-label="Before and after comparison: drag to reveal"
        aria-valuetext={`${pos}% before`}
        className="absolute inset-0 z-10 h-full w-full cursor-ew-resize opacity-0 [touch-action:pan-y]"
      />
      <span className="pointer-events-none absolute bottom-4 left-4 rounded-full bg-black/55 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">Before</span>
      <span className="pointer-events-none absolute bottom-4 right-4 rounded-full bg-black/55 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">After</span>
    </div>
  );
}
