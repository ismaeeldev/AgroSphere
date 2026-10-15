"use client";

import { useEffect } from "react";
import { useNetworkStatus } from "@/hooks/shared/useNetworkStatus";

// Every interface's nav is itself `fixed top-0`, so this banner (also fixed,
// to stay visible regardless of scroll position) needs page content pushed down
// by its own height while visible, or it silently overlaps every interface's nav.
// Toggling a data attribute on <html> lets globals.css push content down uniformly
// without this component needing to know about any specific interface's chrome.
const BANNER_HEIGHT_PX = 37;

export function OfflineBanner() {
  const { isOnline } = useNetworkStatus();

  useEffect(() => {
    document.documentElement.toggleAttribute("data-offline-banner-visible", !isOnline);
    return () => document.documentElement.removeAttribute("data-offline-banner-visible");
  }, [isOnline]);

  if (isOnline) return null;

  return (
    <div
      className="fixed top-0 left-0 right-0 z-[100] bg-card border-b py-2 px-4 flex items-center justify-center gap-2"
      style={{ height: BANNER_HEIGHT_PX }}
    >
      <span className="h-2 w-2 rounded-full bg-destructive shrink-0" aria-hidden="true" />
      <p className="text-sm text-foreground">
        Connection lost — check your internet and try again
      </p>
    </div>
  );
}
