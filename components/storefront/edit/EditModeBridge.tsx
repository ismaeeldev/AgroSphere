"use client";

import { useEffect } from "react";
import type { PageKey } from "@/lib/cms/shared";

// 17.3 step 4: the canvas bridge mount point. Pages render this ONLY when isEditModeFor(tenant) is true, so a visitor's HTML contains no reference to it
// and the browser never requests its chunk. The bridge implementation itself is a dynamic import (lib/cms/editor-bridge-core.ts + the zod protocol),
// started after hydration. Renders nothing; the overlay layer is created by the bridge with DOM APIs (never innerHTML).
//
// Refresh = reload THIS document. It used to be router.refresh(), but that re-fetches the page as an RSC request, which browsers send with
// Sec-Fetch-Dest: empty (not iframe): the proxy then no longer recognises an editor canvas request, so the response lost every data-cms-* attribute and the
// draft bypass (live finding, B2): after any saved layout change or publish the canvas showed the PUBLISHED page and nothing in it was editable. A document
// reload is a real iframe navigation (same URL, ?__edit=1), so it is allowed, renders the draft with edit attributes, and the bridge simply says hello again.
export default function EditModeBridge({ pageKey, buildId }: { pageKey: PageKey; buildId: string }) {
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void import("@/lib/cms/editor-bridge-core").then((m) => {
      if (cancelled) return;
      stop = m.startBridge({ pageKey, buildId, refresh: () => window.location.reload() }).stop;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [pageKey, buildId]);
  return null;
}
