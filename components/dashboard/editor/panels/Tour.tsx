"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { stepAfter, TOUR_STEPS } from "@/lib/editor/tour";
import { t } from "@/lib/editor/strings";

// 17.16 section 6 #1: the first-run tour. 5 steps, skippable (Escape too), a spotlight ring + popover that fade (opacity only, instant under reduced motion).
// Focus moves into the popover and returns to `returnTo` (the opener, or the shell) when the tour ends.
export function Tour({ onEnd }: { onEnd: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const pop = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(typeof document === "undefined" ? null : document.activeElement);
  const step = TOUR_STEPS[i];

  useEffect(() => {
    const place = () => {
      const el = document.querySelector<HTMLElement>(step.target);
      const r = el?.getBoundingClientRect();
      setBox(r && r.width > 0 && r.height > 0 ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
    };
    place();
    window.addEventListener("resize", place);
    pop.current?.focus();
    return () => window.removeEventListener("resize", place);
  }, [step]);

  const end = () => {
    onEnd();
    const o = opener.current;
    requestAnimationFrame(() => (o instanceof HTMLElement ? o : document.querySelector<HTMLElement>('[data-testid="editor-publish"]'))?.focus());
  };
  const go = (a: "next" | "back" | "skip") => {
    const n = stepAfter(i, a);
    if (n === null) end();
    else setI(n);
  };

  // Escape ends the tour from anywhere (focus may have moved to the canvas / inspector since the card is not modal)
  const endRef = useRef(end);
  useEffect(() => { endRef.current = end; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); endRef.current(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const vw = typeof window === "undefined" ? 1200 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const W = 320;
  const style = box
    ? { top: Math.min(vh - 220, box.top + box.height + 12), left: Math.max(12, Math.min(vw - W - 12, box.left)) }
    : { top: Math.max(12, vh / 2 - 110), left: Math.max(12, vw / 2 - W / 2) };

  return (
    // B3: NON-modal. The wrapper and the dim layer never take pointer events, so the canvas stays clickable while the tour is open; only the card does.
    <div className="pointer-events-none fixed inset-0" style={{ zIndex: "var(--ed-z-modal, 60)" }} data-testid="tour">
      <div className="pointer-events-none absolute inset-0 bg-foreground/10" aria-hidden="true" data-testid="tour-backdrop" />
      {box ? <div className="pointer-events-none absolute start-0 top-0 rounded-lg ring-2 ring-primary ring-offset-2 ring-offset-background transition-transform duration-200 ease-out motion-reduce:transition-none" style={{ transform: `translate(${box.left - 4}px, ${box.top - 4}px)`, width: box.width + 8, height: box.height + 8 }} aria-hidden="true" data-testid="tour-spotlight" /> : null}
      <div ref={pop} role="dialog" aria-modal="false" data-testid="tour-card" aria-label={t("tour.label")} tabIndex={-1} className="pointer-events-auto absolute flex w-80 start-0 top-0 flex-col gap-3 rounded-2xl border bg-card p-5 shadow-[var(--ed-shadow-frame)] outline-none transition-transform duration-200 ease-out motion-reduce:transition-none" style={{ transform: `translate(${style.left}px, ${style.top}px)` }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); go("skip"); } }}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium text-muted-foreground" data-testid="tour-step">{t("tour.step", { n: i + 1, total: TOUR_STEPS.length })}</p>
          <div aria-hidden="true" className="flex items-center gap-1.5">
            {TOUR_STEPS.map((_, d) => <span key={d} className={`h-1.5 rounded-full ${d === i ? "w-5 bg-primary" : d < i ? "w-1.5 bg-primary/50" : "w-1.5 bg-border"}`} />)}
          </div>
        </div>
        <h2 className="font-heading text-base">{t(step.title)}</h2>
        <p className="text-sm text-muted-foreground">{t(step.body)}</p>
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => go("skip")} data-testid="tour-skip">{t("tour.skip")}</Button>
          <div className="flex gap-2">
            {i > 0 ? <Button variant="outline" size="sm" onClick={() => go("back")}>{t("tour.back")}</Button> : null}
            <Button size="sm" onClick={() => go("next")} data-testid="tour-next">{i === TOUR_STEPS.length - 1 ? t("tour.done") : t("tour.next")}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
