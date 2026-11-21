"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { CANVAS_H, CANVAS_W, MOCK_VIEWS, PHONE_H, PHONE_W, PhoneStoreView, type MockView } from "@/components/marketing/mockups/views";

export type { MockView };

type Crop = { x: number; y: number; w: number };
const STORE_VIEWS: MockView[] = ["storefront", "dose", "chat", "diagnose", "nearby"];
/** On narrow containers the full 880px canvas would render text at ~4px, so lead with the readable part (no sidebar). */
const mobileCropFor = (view: MockView): Crop => (STORE_VIEWS.includes(view) ? { x: 0, y: 0, w: 700 } : { x: 158, y: 36, w: 640 });

/**
 * A product view drawn in HTML/CSS on a fixed 880x550 canvas and scaled to its container (ResizeObserver, so the box keeps its
 * 16:10 aspect-ratio from the first paint: no layout shift). The canvas is hidden from assistive tech; `label` is the accessible
 * description of the picture. `url` adds a quiet browser bar; the "Sample data" tag keeps the picture honest.
 */
export function ProductMock({
  view,
  label,
  url,
  className,
  sampleTag = true,
  crop,
  tagSide = "right",
}: {
  view: MockView;
  label: string;
  url?: string;
  className?: string;
  sampleTag?: boolean;
  /** Show only a window of the canvas (x, y, width in canvas px) so small tiles lead with the readable part of the view. */
  crop?: { x: number; y: number; w: number };
  tagSide?: "left" | "right" | "top-left";
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [narrow, setNarrow] = useState(false);
  const View = MOCK_VIEWS[view];
  const eff: Crop | undefined = crop ?? (narrow ? mobileCropFor(view) : undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const isNarrow = el.clientWidth < 520;
      setNarrow(isNarrow);
      setScale(el.clientWidth / (crop?.w ?? (isNarrow ? mobileCropFor(view).w : CANVAS_W)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [crop?.w, view]);

  return (
    <figure
      role="img"
      aria-label={label}
      className={cn("group/mock relative overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10 shadow-[0_60px_120px_-50px_rgba(10,50,22,0.6),0_20px_44px_-24px_rgba(10,50,22,0.3)]", className)}
    >
      {url && (
        <div aria-hidden="true" className="flex items-center gap-3 border-b border-border/70 bg-muted/50 px-4 py-2.5">
          <div className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-[#ff5f57]/80" />
            <span className="size-2.5 rounded-full bg-[#febc2e]/80" />
            <span className="size-2.5 rounded-full bg-[#28c840]/80" />
          </div>
          <div className="mx-auto max-w-sm flex-1 truncate rounded-md bg-background/90 px-3 py-1 text-center font-mono text-[11px] text-muted-foreground ring-1 ring-border/60">{url}</div>
          {sampleTag ? <span className="rounded-full bg-foreground/70 px-2 py-0.5 text-[10px] font-medium text-background">Sample data</span> : <div className="w-10" />}
        </div>
      )}
      <div ref={box} aria-hidden="true" className="relative w-full overflow-hidden" style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}>
        <div
          className="absolute left-0 top-0 origin-top-left select-none transition-opacity duration-300 motion-reduce:transition-none"
          style={{ width: CANVAS_W, height: CANVAS_H, ...(eff ? { maskImage: "linear-gradient(90deg, #000 80%, transparent)", WebkitMaskImage: "linear-gradient(90deg, #000 80%, transparent)" } : {}), transform: `translate(${-(eff?.x ?? 0) * (scale ?? 0)}px, ${-(eff?.y ?? 0) * (scale ?? 0)}px) scale(${scale ?? 0})`, opacity: scale === null ? 0 : 1 }}
        >
          <View />
        </div>
        {sampleTag && !url && <span className={cn("absolute rounded-full bg-foreground/70 px-2 py-0.5 text-[10px] font-medium text-background backdrop-blur-sm", tagSide === "top-left" ? "left-2 top-2" : tagSide === "left" ? "bottom-2 left-2" : "bottom-2 right-2")}>Sample data</span>}
      </div>
    </figure>
  );
}

/** The farmer storefront on a phone: same scaling approach, 300x650 canvas. */
export function PhoneMock({ label, className }: { label: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScale(el.clientWidth / PHONE_W);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <figure role="img" aria-label={label} className={cn("rounded-[2rem] bg-foreground p-1.5 shadow-[0_40px_70px_-25px_rgba(10,50,22,0.6)] ring-1 ring-white/20", className)}>
      <div ref={box} aria-hidden="true" className="relative w-full overflow-hidden rounded-[1.6rem] bg-card" style={{ aspectRatio: `${PHONE_W} / ${PHONE_H}` }}>
        <div className="absolute left-0 top-0 origin-top-left select-none" style={{ width: PHONE_W, height: PHONE_H, transform: `scale(${scale ?? 0})`, opacity: scale === null ? 0 : 1 }}>
          <PhoneStoreView />
        </div>
      </div>
    </figure>
  );
}
