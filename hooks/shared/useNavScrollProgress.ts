"use client"

import { useEffect, type RefObject } from "react"

// Scroll-LINKED navbar morph: instead of flipping between two looks at a pixel threshold (which starts a timed animation mid-scroll and
// can stutter or flicker), the header gets a continuous --nav-p (0 at the top -> 1 after `range` px, smoothstep-eased). CSS maps it to the
// capsule's opacity, width and scale, so the bar follows the finger/wheel exactly, reverses instantly, and never re-renders React.
export function useNavScrollProgress(ref: RefObject<HTMLElement | null>, range = 96) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const apply = () => {
      raf = 0
      const t = Math.min(1, Math.max(0, window.scrollY / range))
      el.style.setProperty("--nav-p", (t * t * (3 - 2 * t)).toFixed(4))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply)
    }
    apply()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [ref, range])
}
