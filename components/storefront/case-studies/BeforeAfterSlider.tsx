"use client";

import { useRef, useState } from "react";

// Module 10.2 - the before/after comparison hero. A native <input type="range"> sits over the image, so mouse, touch AND keyboard (arrow keys /
// Home / End) all work; the focus ring is drawn on the wrapper. The reveal position is written through the CSSOM (clip-path / left) because the
// page's CSP blocks inline style attributes; the 50% starting point is plain classes so it is right on first paint, before any script runs.
// A click on the picture glides to that spot; dragging follows the pointer with no lag.
export function BeforeAfterSlider({ before, after, label }: { before: string | null; after: string | null; label: string }) {
  const [pos, setPos] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [touched, setTouched] = useState(false);
  const clip = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const apply = (v: number) => {
    setPos(v);
    clip.current?.style.setProperty("clip-path", `inset(0 ${100 - v}% 0 0)`);
    handle.current?.style.setProperty("left", `${v}%`);
  };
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
  const glide = dragging ? "" : "transition-[clip-path,left] duration-300 ease-out motion-reduce:transition-none";
  return (
    <div className="relative aspect-[16/10] select-none overflow-hidden rounded-3xl border bg-muted shadow-lg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- remote tenant image */}
      <img src={after} alt={`After: ${label}`} fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      <div ref={clip} className={`absolute inset-0 [clip-path:inset(0_50%_0_0)] ${glide}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote tenant image */}
        <img src={before} alt={`Before: ${label}`} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      </div>
      <div ref={handle} className={`pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-card shadow ${glide}`}>
        <div
          className={`absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-secondary/40 bg-card shadow-xl transition-transform duration-200 motion-reduce:transition-none ${dragging ? "scale-110" : "scale-100"} ${touched ? "" : "animate-pulse motion-reduce:animate-none"}`}
        >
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
        onChange={(e) => {
          setTouched(true);
          apply(Math.min(100, Math.max(0, Number(e.target.value) || 0)));
        }}
        onPointerDown={() => setDragging(true)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onBlur={() => setDragging(false)}
        aria-label="Before and after comparison: drag to reveal"
        aria-valuetext={`${pos}% before`}
        className="absolute inset-0 z-10 h-full w-full cursor-ew-resize opacity-0 [touch-action:pan-y]"
      />
      <span className="pointer-events-none absolute bottom-4 left-4 rounded-full bg-black/55 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">Before</span>
      <span className="pointer-events-none absolute bottom-4 right-4 rounded-full bg-black/55 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">After</span>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs font-semibold text-white transition-opacity duration-500 motion-reduce:transition-none ${touched ? "opacity-0" : "opacity-100"}`}
      >
        Drag to compare
      </span>
    </div>
  );
}
