"use client"

import { useEffect, useState } from "react"

// First consumer: Module 4.5's subdomain live-availability check (debounces the check-subdomain
// request to one per pause-in-typing, not one per keystroke).
export function useDebounce<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timeout)
  }, [value, delayMs])

  return debounced
}
