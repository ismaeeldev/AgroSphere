"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";
function subscribe(cb: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** True when the user asked for reduced motion; also true on the server so nothing animates before we know. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => true);
}

/** Legend toggle state. Never lets the last visible series be hidden. */
export function useSeriesToggle(keys: string[]) {
  const [raw, setHidden] = useState<Set<string>>(() => new Set());
  const sig = keys.join("|");
  // Derived, not synced by an effect: keys that no longer exist simply stop counting as hidden.
  const hidden = useMemo(() => new Set([...raw].filter((k) => keys.includes(k))), // eslint-disable-next-line react-hooks/exhaustive-deps
    [raw, sig]);
  const toggle = useCallback(
    (key: string) =>
      setHidden((h) => {
        const next = new Set([...h].filter((k) => keys.includes(k)));
        if (next.has(key)) next.delete(key);
        else if (keys.length - next.size > 1) next.add(key);
        return next;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig],
  );
  return { hidden, toggle };
}
