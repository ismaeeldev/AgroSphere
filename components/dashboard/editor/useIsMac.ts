"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const read = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
// Server and first client render say "not a Mac" so hydration matches; the real value is read straight after.
export function useIsMac(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
