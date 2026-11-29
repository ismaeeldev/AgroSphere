"use client";

import { useEffect, useRef } from "react";

// Seamless looping background video. The browser's native `loop` shows a visible jump when the clip restarts, so this stacks two copies of
// the clip and cross-fades them: shortly before the playing copy ends, the other copy starts from 0 and fades in ON TOP of it while the first
// stays fully visible underneath, then the old copy is hidden and rewound. No hard cut, no black frame, no dip in the picture.
// - The second copy only starts loading once the first can play through, so it comes from the browser cache (one download, not two).
// - Both copies keep the native `loop` attribute as a safety net: if the tab was in the background when a clip ended, it still restarts.
// Decorative (aria-hidden) and muted. The caller mounts it only where the panel is actually visible (never on phones or for reduced motion).
const FADE_S = 1.2;

export function LoopingVideo({ src, poster, className }: { src: string; poster?: string; className?: string }) {
  const a = useRef<HTMLVideoElement>(null);
  const b = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const va = a.current;
    const vb = b.current;
    if (!va || !vb) return;
    let active = va;
    let idle = vb;
    let raf = 0;
    let switching = false;
    let swapTimer = 0;
    let rewindFrame = 0;

    // The playing copy stays fully visible underneath while the next copy fades in on top; z-index decides which is on top.
    va.style.opacity = "1";
    va.style.zIndex = "2";
    vb.style.opacity = "0";
    vb.style.zIndex = "1";
    void va.play().catch(() => {});

    // Arm the second copy only once the first has buffered enough to play through (then the bytes are in the browser cache).
    const arm = () => {
      if (vb.getAttribute("src")) return;
      vb.src = src;
      vb.load();
    };
    if (va.readyState >= 4) arm();
    else va.addEventListener("canplaythrough", arm, { once: true });

    const tick = () => {
      const d = active.duration;
      if (!switching && idle.readyState >= 3 && Number.isFinite(d) && d > FADE_S * 2 && active.currentTime >= d - FADE_S) {
        switching = true;
        const from = active;
        const to = idle;
        from.style.zIndex = "1";
        to.style.zIndex = "2";
        to.currentTime = 0;
        void to.play().catch(() => {});
        to.style.opacity = "1"; // fades in over FADE_S (CSS transition)
        swapTimer = window.setTimeout(() => {
          from.style.transition = "none";
          from.style.opacity = "0";
          from.pause();
          from.currentTime = 0;
          rewindFrame = requestAnimationFrame(() => {
            from.style.transition = `opacity ${FADE_S}s linear`;
          });
          active = to;
          idle = from;
          switching = false;
        }, FADE_S * 1000 + 100);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    // A hidden tab may pause playback: resume the visible copy when the tab returns.
    const onVisible = () => {
      if (!document.hidden) void active.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(rewindFrame);
      window.clearTimeout(swapTimer);
      va.removeEventListener("canplaythrough", arm);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [src]);

  const common = "absolute inset-0 h-full w-full object-cover";
  const fade = { transition: `opacity ${FADE_S}s linear` } as const;
  return (
    <div className={`${className ?? ""} isolate`} aria-hidden="true">
      <video ref={a} src={src} muted loop playsInline preload="auto" poster={poster} className={common} style={fade} />
      <video ref={b} muted loop playsInline preload="none" className={common} style={{ ...fade, opacity: 0 }} />
    </div>
  );
}
