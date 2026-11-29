"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Leaf, ZoomIn, ZoomOut } from "lucide-react";
import { SafeImg } from "@/components/storefront/sections/SafeImg";
import { deliveryImageUrl } from "@/lib/storefront/image-delivery";

// SF1: product gallery. Large image with blur-up placeholder, click / Enter / Space zoom that follows the pointer,
// swipe on touch, ArrowLeft/ArrowRight/Home/End on the stage and on the thumbnails, thumbnail strip with a counter.
// transform/opacity only; reduced motion removes the transitions.

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const ZOOM = 2.2;
const SWIPE_PX = 48;

export function ProductGallery({ images, name }: { images: string[]; name: string }) {
  const [index, setIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [origin, setOrigin] = useState({ x: 50, y: 50 });
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const down = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const count = images.length;
  const safeIndex = Math.min(index, Math.max(0, count - 1));
  const current = images[safeIndex] ?? null;

  // Warm the browser cache for a photo the shopper is about to open (hover / focus on its thumbnail), so the swap is instant instead of flashing the placeholder.
  function warm(img: string) {
    if (typeof window === "undefined") return;
    const pre = new window.Image();
    pre.decoding = "async";
    pre.src = deliveryImageUrl(img, 640) ?? img;
  }

  function go(next: number) {
    if (count < 2) return;
    setZoomed(false);
    setIndex((next + count) % count);
  }

  function track(e: React.PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    setOrigin({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowRight") { e.preventDefault(); go(safeIndex + 1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(safeIndex - 1); }
    else if (e.key === "Home") { e.preventDefault(); go(0); }
    else if (e.key === "End") { e.preventDefault(); go(count - 1); }
    else if (e.key === "Escape" && zoomed) { setZoomed(false); }
    else if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && current) { e.preventDefault(); setZoomed((z) => !z); }
  }

  if (!current) {
    return (
      <div className="flex aspect-square w-full items-center justify-center rounded-3xl border border-border bg-muted/50" role="img" aria-label={`${name}: no photo available`}>
        <Leaf className="size-24 text-muted-foreground/30" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="w-full" role="group" aria-roledescription="carousel" aria-label={`${name} photos`}>
      <div
        tabIndex={0}
        onKeyDown={onKey}
        aria-label={`Photo ${safeIndex + 1} of ${count}. ${zoomed ? "Zoomed in" : "Press Enter to zoom"}${count > 1 ? ", arrow keys change photo" : ""}`}
        className={`relative aspect-square w-full touch-pan-y select-none overflow-hidden rounded-3xl border border-border bg-card shadow-sm [clip-path:inset(0_round_1.5rem)] ${FOCUS_RING} ${zoomed ? "cursor-zoom-out" : "cursor-zoom-in"} ${loaded[current] ? "" : "sf-img-ph"}`}
        onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY }; moved.current = false; }}
        onPointerMove={(e) => { if (zoomed) track(e); if (down.current && Math.abs(e.clientX - down.current.x) > 6) moved.current = true; }}
        onPointerUp={(e) => {
          const d = down.current;
          down.current = null;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (!zoomed && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(e.clientY - d.y)) { go(safeIndex + (dx < 0 ? 1 : -1)); return; }
          if (!moved.current) { track(e); setZoomed((z) => !z); }
        }}
        onPointerLeave={() => { down.current = null; }}
      >
        <SafeImg
          key={current}
          src={deliveryImageUrl(current, 640) ?? current}
          srcSet={`${deliveryImageUrl(current, 320) ?? current} 640w, ${deliveryImageUrl(current, 512) ?? current} 1024w, ${deliveryImageUrl(current, 800) ?? current} 1600w`}
          sizes="(min-width: 1024px) 560px, 100vw"
          fetchPriority={safeIndex === 0 ? "high" : "auto"}
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded((l) => ({ ...l, [current]: true }))}
          alt={`${name}, photo ${safeIndex + 1} of ${count}`}
          className={`absolute inset-0 h-full w-full object-cover transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none`}
          style={{ transform: zoomed ? `scale(${ZOOM})` : "scale(1)", transformOrigin: `${origin.x}% ${origin.y}%` }}
          fallback={<Leaf className="absolute inset-0 m-auto size-24 text-muted-foreground/30" aria-hidden="true" />}
        />
        <span className="pointer-events-none absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-card/90 text-foreground shadow-sm backdrop-blur" aria-hidden="true">
          {zoomed ? <ZoomOut className="size-5" /> : <ZoomIn className="size-5" />}
        </span>
        {count > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={(e) => { e.stopPropagation(); go(safeIndex - 1); }} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} className={`absolute left-3 top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 shadow-sm backdrop-blur transition-colors hover:bg-card md:flex ${FOCUS_RING}`}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" aria-label="Next photo" onClick={(e) => { e.stopPropagation(); go(safeIndex + 1); }} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} className={`absolute right-3 top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 shadow-sm backdrop-blur transition-colors hover:bg-card md:flex ${FOCUS_RING}`}>
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
            <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-card/90 px-2.5 py-1 text-xs font-semibold text-foreground shadow-sm backdrop-blur" aria-hidden="true">
              {safeIndex + 1} / {count}
            </span>
          </>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{`Photo ${safeIndex + 1} of ${count}`}</p>

      {count > 1 && (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Choose a photo">
          {images.map((img, idx) => (
            <li key={img + idx} className="shrink-0">
              <button
                type="button"
                onClick={() => go(idx)}
                onPointerEnter={() => warm(img)}
                onFocus={() => warm(img)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") { e.preventDefault(); go(idx + 1); (e.currentTarget.closest("ul")?.querySelectorAll("button")[(idx + 1) % count] as HTMLElement | undefined)?.focus(); }
                  if (e.key === "ArrowLeft") { e.preventDefault(); go(idx - 1); (e.currentTarget.closest("ul")?.querySelectorAll("button")[(idx - 1 + count) % count] as HTMLElement | undefined)?.focus(); }
                }}
                aria-label={`Show photo ${idx + 1} of ${count}`}
                aria-current={idx === safeIndex ? "true" : undefined}
                className={`relative size-16 overflow-hidden rounded-xl border bg-card transition-[opacity,box-shadow] duration-200 sm:size-20 ${FOCUS_RING} ${idx === safeIndex ? "border-transparent ring-2 ring-[color:var(--primary)] ring-offset-2" : "border-border opacity-70 hover:opacity-100"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- tenant images are remote (Cloudinary) */}
                <img src={deliveryImageUrl(img, 80) ?? img} alt="" loading="lazy" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
