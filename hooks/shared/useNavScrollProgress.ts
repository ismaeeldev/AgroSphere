"use client"

import { useEffect, type RefObject } from "react"

// Navbar morph driver. The header gets a continuous --nav-p (0 at the top -> 1 after `range` px of scroll, smoothstep-eased) and CSS maps it to
// the capsule's opacity, width and scale. Two layers of smoothing make it feel right on every input device:
//  1. scroll-LINKED: the target follows scrollY, so it reverses instantly and never depends on a pixel threshold;
//  2. TIME-SMOOTHED: the displayed value chases the target with frame-rate independent exponential smoothing (~70 ms time constant, settled in
//     ~250 ms). A single mouse-wheel notch jumps scrollY by ~100 px; without this the whole morph would snap in one frame.
// Nothing re-renders React: one CSS variable is written per animation frame, only while the value is still moving. Reduced motion snaps.
const TAU_MS = 70
const EPS = 0.0008

export function useNavScrollProgress(ref: RefObject<HTMLElement | null>, range = 96) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
    const targetNow = () => {
      const t = Math.min(1, Math.max(0, window.scrollY / range))
      return t * t * (3 - 2 * t)
    }
    let shown = targetNow() // first paint is already correct (deep link / back-button scroll restore): no animation on load
    let raf = 0
    let last = 0
    const write = () => el.style.setProperty("--nav-p", shown.toFixed(4))
    const frame = (now: number) => {
      const target = targetNow()
      const dt = last ? Math.min(64, now - last) : 16
      last = now
      if (reduce.matches) shown = target
      else shown += (target - shown) * (1 - Math.exp(-dt / TAU_MS))
      if (Math.abs(target - shown) < EPS) shown = target
      write()
      if (shown !== target) raf = requestAnimationFrame(frame)
      else {
        raf = 0
        last = 0
      }
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(frame)
    }
    write()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [ref, range])
}
