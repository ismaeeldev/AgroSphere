"use client";

import { useEffect, useRef } from "react";

// Success-rate bar that fills from empty when it scrolls into view. The width is written through the CSSOM (not an inline style attribute,
// which the page's CSP blocks), and the number beside it is always rendered, so nothing depends on the animation.
export function ConfidenceBar({ value }: { value: number }) {
  const v = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  const fill = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = fill.current;
    const t = track.current;
    if (!f || !t) return;
    const set = () => f.style.setProperty("width", `${v}%`);
    if (typeof IntersectionObserver === "undefined") {
      set();
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          set();
          io.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(t);
    return () => io.disconnect();
  }, [v]);
  return (
    <div ref={track} role="progressbar" aria-label="Success rate" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className="h-2 flex-1 overflow-hidden rounded-full bg-primary/15">
      <div ref={fill} className="h-full w-0 rounded-full bg-primary-ink transition-[width] duration-1000 ease-out motion-reduce:transition-none" />
    </div>
  );
}
