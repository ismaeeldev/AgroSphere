"use client"

import { useRef, useSyncExternalStore } from "react"

// Tracks whether the page has scrolled past `threshold` pixels, via useSyncExternalStore rather
// than a useState+useEffect pair — getSnapshot is read synchronously on every render (including
// the very first client render), so a visitor landing already-scrolled (a mid-page anchor link,
// a browser back-button scroll-position restoration, a deep link) gets the correct state
// immediately, with no "setState inside an effect" cascading-render lint violation and no window
// where the navbar briefly shows the wrong (not-yet-synced) state before the next scroll event.
function subscribe(onStoreChange: () => void) {
  window.addEventListener("scroll", onStoreChange, { passive: true })
  return () => window.removeEventListener("scroll", onStoreChange)
}

// Hysteresis: the state turns ON past `threshold` and OFF only again below `release` (default: a quarter of the threshold), so a visitor resting
// at the boundary (or a trackpad bounce) never makes the navbar flicker between its two looks.
export function useScrolled(threshold = 40, release = Math.floor(threshold / 4)): boolean {
  const last = useRef(false)
  return useSyncExternalStore(
    subscribe,
    () => {
      const y = window.scrollY
      if (!last.current && y > threshold) last.current = true
      else if (last.current && y < release) last.current = false
      return last.current
    },
    () => false // server snapshot — matches the pre-hydration transparent-hero default
  )
}
