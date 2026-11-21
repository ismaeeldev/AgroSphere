"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList, Package, Pause, Play, ShoppingBag, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEMO_TABS, SCENE_TICKS, SETTLED, TICK_MS, type DemoTabId } from "./demo-data";
import { usePrefersReducedMotion } from "./use-reduced-motion";
type Scenes = typeof import("./DemoPanels");

// A live, pausable product demo built from real React scenes and seeded sample data.
// - One state machine: scene index + tick `t`, advanced by ONE interval (250 ms) that only runs while the demo is in view,
//   the document is visible and the visitor has not paused it. No per-frame JS: scenes derive their frame from `t` and the
//   browser animates transform/opacity transitions.
// - First frame (SSR, no JS, reduced motion) is the settled end state of the first scene, never blank.
// - All four panels are stacked in ONE grid cell with a fixed height, so switching tabs or streaming data never shifts layout.
// - The animated content is aria-hidden; each panel carries a short static description. There is no aria-live region.
const ICONS = { orders: ClipboardList, inventory: Package, ai: Sparkles, store: ShoppingBag } as const;

/** `statics`: server-rendered settled frames (stable elements, so inactive panels never re-render). The scene code that animates them is
 *  a separate chunk loaded on idle once the demo is in view, so it costs no hydration or main-thread time before first interaction. */
export function LiveDemo({ host, statics, className }: { host: string; statics: Record<DemoTabId, React.ReactNode>; className?: string }) {
  const [scenes, setScenes] = useState<Scenes | null>(null);
  const [clock, setClock] = useState({ scene: 0, t: SETTLED });
  const { scene, t } = clock;
  const reduced = usePrefersReducedMotion();
  const [userPlay, setUserPlay] = useState<boolean | null>(null); // null = follow the OS preference
  const playing = userPlay ?? !reduced;
  const [inView, setInView] = useState(false);
  const [visible, setVisible] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Reduced motion: no autoplay (play control stays available). Visibility + in-view gates for the timer.
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    const el = rootRef.current;
    let io: IntersectionObserver | undefined;
    if (el && "IntersectionObserver" in window) {
      io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.3 });
      io.observe(el);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!inView || scenes) return;
    const load = () => void import("./DemoPanels").then(setScenes);
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const id = ric ? ric(load, { timeout: 2500 }) : window.setTimeout(load, 1200);
    return () => { if (!ric) window.clearTimeout(id); };
  }, [inView, scenes]);

  const running = playing && inView && visible && !!scenes;
  useEffect(() => {
    if (!running) return;
    if (!started.current) {
      started.current = true;
      setClock((c) => ({ ...c, t: 0 })); // first run: replay the current scene from the start
    }
    const id = window.setInterval(() => {
      setClock((c) => (c.t + 1 > SCENE_TICKS ? { scene: (c.scene + 1) % DEMO_TABS.length, t: 0 } : { ...c, t: c.t + 1 }));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [running]);

  const select = useCallback((i: number) => {
    setClock({ scene: i, t: playing ? 0 : SETTLED });
    started.current = true;
  }, [playing]);

  const toggle = () => {
    if (playing) return setUserPlay(false);
    if (t >= SETTLED) setClock((c) => ({ ...c, t: 0 }));
    started.current = true;
    setUserPlay(true);
  };

  function onKeyDown(e: React.KeyboardEvent) {
    const n = DEMO_TABS.length;
    const next = e.key === "ArrowRight" ? (scene + 1) % n : e.key === "ArrowLeft" ? (scene - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    select(next);
    tabRefs.current[next]?.focus();
  }

  const tab = DEMO_TABS[scene];
  const label = playing ? "Pause demo animation" : "Play demo animation";

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label="Interactive product demo with sample data"
      className={cn("@container overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_50px_100px_-45px_rgba(10,50,22,0.55),0_18px_40px_-24px_rgba(10,50,22,0.3)] ring-1 ring-foreground/5", className)}
    >
      {/* browser chrome (decorative) */}
      <div aria-hidden="true" className="flex items-center gap-3 border-b border-border/70 bg-muted/50 px-3.5 py-2.5">
        <div className="flex gap-1.5"><span className="size-2.5 rounded-full bg-[#ff5f57]/80" /><span className="size-2.5 rounded-full bg-[#febc2e]/80" /><span className="size-2.5 rounded-full bg-[#28c840]/80" /></div>
        <div className="mx-auto min-w-0 max-w-sm flex-1 truncate rounded-md bg-background/90 px-3 py-1 text-center font-mono text-[11px] text-muted-foreground ring-1 ring-border/60">{host}{tab.path}</div>
        <span className="hidden shrink-0 rounded-full bg-foreground/75 px-2 py-0.5 text-[11px] font-medium text-background @md:inline">Sample data</span>
      </div>

      {/* tabs */}
      <div role="tablist" aria-label="Product demo views" onKeyDown={onKeyDown} className="grid grid-cols-2 gap-1 border-b border-border/70 bg-card p-1.5 @md:grid-cols-4">
        {DEMO_TABS.map((d, i) => {
          const Icon = ICONS[d.id as DemoTabId];
          const on = i === scene;
          return (
            <button
              key={d.id}
              ref={(el) => { tabRefs.current[i] = el; }}
              role="tab"
              id={`demo-tab-${d.id}`}
              aria-selected={on}
              aria-controls={`demo-panel-${d.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => select(i)}
              className={cn("relative flex min-h-11 items-center justify-center gap-1.5 overflow-hidden rounded-lg px-2 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-primary/[0.07] text-primary-ink" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
            >
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{d.label}</span>
              {on && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-brand-action transition-transform duration-[250ms] ease-linear" style={{ transform: `scaleX(${Math.min(1, t / SCENE_TICKS)})` }} />}
            </button>
          );
        })}
      </div>

      {/* panels: one grid cell, fixed height, inactive ones invisible */}
      <div className="grid h-[28rem] bg-background @lg:h-[26rem]">
        {DEMO_TABS.map((d, i) => (
          <div key={d.id} role="tabpanel" id={`demo-panel-${d.id}`} aria-labelledby={`demo-tab-${d.id}`} data-active={i === scene} className="lp-panel col-start-1 row-start-1 min-h-0 overflow-hidden">
            <p className="sr-only">{d.blurb}</p>
            <div aria-hidden="true" className="h-full select-none">
              {i === scene && scenes ? (d.id === "orders" ? <scenes.OrdersScene t={t} /> : d.id === "inventory" ? <scenes.InventoryScene t={t} /> : d.id === "ai" ? <scenes.AiScene t={t} /> : <scenes.StoreScene t={t} />) : statics[d.id as DemoTabId]}
            </div>
          </div>
        ))}
      </div>

      {/* footer: honesty label + pause control (WCAG 2.2.2) */}
      <div className="flex min-h-11 items-center justify-between gap-3 border-t border-border/70 bg-muted/40 px-3">
        <p className="min-w-0 truncate text-[11px] text-muted-foreground">Sample data. Not real customers or orders.</p>
        <button
          type="button"
          onClick={toggle}
          aria-label={label}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
          <span aria-hidden="true">{playing ? "Pause" : "Play"}</span>
        </button>
      </div>
    </div>
  );
}
