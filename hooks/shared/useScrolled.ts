"use client"

import { useSyncExternalStore } from "react"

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

export function useScrolled(threshold = 40): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.scrollY > threshold,
    () => false // server snapshot — matches the pre-hydration transparent-hero default
  )
}
