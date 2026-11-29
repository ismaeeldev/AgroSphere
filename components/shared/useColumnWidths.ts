"use client";

import { useCallback, useEffect, useState } from "react";

export const MIN_COL_WIDTH = 72;
const PREFIX = "agro.dt.widths.";

/**
 * User-resized column widths (px by column id) for a DataTable, kept per table in localStorage so a layout survives a
 * reload. Empty = the browser's automatic layout. Storage is read after mount (never during render) so SSR and the
 * first client render agree; every storage access is guarded (private mode, blocked site data).
 */
export function useColumnWidths(storageKey: string | null) {
  const [widths, setWidths] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = window.localStorage.getItem(PREFIX + storageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (parsed && typeof parsed === "object") {
        const clean: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === "number" && Number.isFinite(v)) clean[k] = Math.max(MIN_COL_WIDTH, Math.round(v));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- post-mount storage read (SSR must render the default)
        if (Object.keys(clean).length > 0) setWidths(clean);
      }
    } catch {
      /* storage unavailable: widths just do not persist */
    }
  }, [storageKey]);

  const commit = useCallback(
    (next: Record<string, number>) => {
      setWidths(next);
      if (!storageKey) return;
      try {
        if (Object.keys(next).length === 0) window.localStorage.removeItem(PREFIX + storageKey);
        else window.localStorage.setItem(PREFIX + storageKey, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [storageKey],
  );

  const reset = useCallback(() => commit({}), [commit]);
  return { widths, setWidths, commit, reset, custom: Object.keys(widths).length > 0 };
}
