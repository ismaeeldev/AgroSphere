import { useEffect, useRef, useState } from "react";

const OFFLINE_DEBOUNCE_MS = 1500;

export function useNetworkStatus(): { isOnline: boolean } {
  // Always initialize to `true` (matching SSR, where `navigator` doesn't exist) —
  // reading navigator.onLine here would mismatch the server-rendered output
  // whenever the client's real value differs, causing a hydration error. The real
  // value is read inside the effect below instead, which only runs client-side
  // after hydration completes.
  const [isOnline, setIsOnline] = useState(true);
  const offlineTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Item 10: check the actual connectivity state once mounted — the event
    // listeners below only fire on a STATE CHANGE, not on initial load, so a page
    // loaded while already offline needs this explicit check.
    if (!navigator.onLine) {
      // Intentional: reading navigator.onLine during render would mismatch SSR (hydration error), so it is read here.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsOnline(false);
    }

    function handleOnline() {
      if (offlineTimeoutRef.current) {
        clearTimeout(offlineTimeoutRef.current);
        offlineTimeoutRef.current = null;
      }
      setIsOnline(true);
    }

    function handleOffline() {
      if (offlineTimeoutRef.current) return;
      offlineTimeoutRef.current = setTimeout(() => {
        setIsOnline(false);
        offlineTimeoutRef.current = null;
      }, OFFLINE_DEBOUNCE_MS);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (offlineTimeoutRef.current) clearTimeout(offlineTimeoutRef.current);
    };
  }, []);

  return { isOnline };
}
