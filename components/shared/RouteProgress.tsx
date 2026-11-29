"use client"

import * as React from "react"
import { usePathname, useSearchParams } from "next/navigation"

/** 2px flat primary bar. Starts on internal link clicks, completes when pathname/search changes. */
function RouteProgressInner() {
  const pathname = usePathname()
  const search = useSearchParams()?.toString()
  const [state, setState] = React.useState<"idle" | "loading" | "done">("idle")
  const first = React.useRef(true)

  React.useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setState("done")
    const t = setTimeout(() => setState("idle"), 200)
    return () => clearTimeout(t)
  }, [pathname, search])

  React.useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.("a")
      if (!a || !a.href || (a.target && a.target !== "_self") || a.hasAttribute("download")) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      setState("loading")
    }
    // Capture phase: Next <Link> calls preventDefault() in its own handler, so a bubbling listener would always see defaultPrevented and never start.
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [])

  React.useEffect(() => {
    if (state !== "loading") return
    const t = setTimeout(() => setState("idle"), 10000)
    return () => clearTimeout(t)
  }, [state])

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5">
      <div
        className="h-full origin-left rtl:origin-right bg-primary-ink motion-reduce:!transition-none"
        data-state={state}
        style={{
          opacity: state === "idle" ? 0 : 1,
          transform: `scaleX(${state === "idle" ? 0 : state === "loading" ? 0.7 : 1})`,
          transition:
            state === "loading"
              ? "transform 8s cubic-bezier(0.1,0.6,0.2,1)"
              : "transform 120ms linear, opacity 150ms linear",
        }}
      />
    </div>
  )
}

export function RouteProgress() {
  return (
    <React.Suspense fallback={null}>
      <RouteProgressInner />
    </React.Suspense>
  )
}
