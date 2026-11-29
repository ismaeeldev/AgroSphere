"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useNetworkStatus } from "@/hooks/shared/useNetworkStatus";

// Every interface's nav is itself `fixed top-0`, so this banner (also fixed,
// to stay visible regardless of scroll position) needs page content pushed down
// by its own height while visible, or it silently overlaps every interface's nav.
// Toggling a data attribute on <html> lets globals.css push content down uniformly
// without this component needing to know about any specific interface's chrome.
const BANNER_HEIGHT_PX = 37;

export function OfflineBanner() {
  const { isOnline } = useNetworkStatus();
  const [dismissed, setDismissed] = useState(false);

  // A new outage shows the banner again (state adjusted during render, not in an effect).
  if (isOnline && dismissed) setDismissed(false);
  const visible = !isOnline && !dismissed;

  useEffect(() => {
    document.documentElement.toggleAttribute("data-offline-banner-visible", visible);
    return () => document.documentElement.removeAttribute("data-offline-banner-visible");
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-0 start-0 end-0 z-[100] bg-card border-b py-2 px-4 flex items-center justify-center gap-2"
      style={{ height: BANNER_HEIGHT_PX }}
    >
      <span className="h-2 w-2 rounded-full bg-destructive shrink-0" aria-hidden="true" />
      <p className="text-sm text-foreground">
        Connection lost — check your internet
      </p>
      <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss connection banner" className="-my-2 ms-2 inline-flex size-11 items-center justify-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:size-8">
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
