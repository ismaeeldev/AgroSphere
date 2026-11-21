"use client";

import dynamic from "next/dynamic";
import type { MapUIProps } from "./MapUI";

// Leaflet cannot run on the server: MapUI is imported client-only (Leaflet + OpenStreetMap-derived Carto
// tiles, no API key needed).
const MapUI = dynamic<MapUIProps>(() => import("./MapUI"), {
  ssr: false,
  loading: () => (
    <div role="status" aria-live="polite" className="flex h-full w-full animate-pulse flex-col items-center justify-center rounded-2xl bg-muted motion-reduce:animate-none">
      <div aria-hidden="true" className="mb-4 h-16 w-16 animate-spin rounded-full border-4 border-border border-t-secondary motion-reduce:animate-none" />
      <p className="text-sm font-bold uppercase tracking-widest text-muted-foreground">Loading map</p>
    </div>
  ),
});

export default MapUI;
