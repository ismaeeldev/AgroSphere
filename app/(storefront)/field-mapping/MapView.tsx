"use client";

import { useEffect, useState } from "react";
import { MapContainer, TileLayer, Polygon, CircleMarker, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng } from "@/lib/field-mapping/shared";

// Keyless tiles: Esri World Imagery (as the original tool used). Vertices are CircleMarkers so no
// third-party marker-icon images are needed.

interface MapViewProps {
  points: LatLng[];
  onAddPoint: (point: LatLng) => void;
  isDrawing: boolean;
  center: [number, number];
  /** A saved boundary to show and fit the view to (the "View" action). */
  viewPoints: LatLng[] | null;
}

function MapController({ center, viewPoints }: { center: [number, number]; viewPoints: LatLng[] | null }) {
  const map = useMap();
  useEffect(() => {
    if (viewPoints && viewPoints.length >= 3) {
      map.fitBounds(L.latLngBounds(viewPoints.map((p) => [p.lat, p.lng] as [number, number])), { padding: [32, 32] });
    } else {
      map.setView(center, map.getZoom());
    }
  }, [center, viewPoints, map]);
  return null;
}

function DrawingLayer({ isDrawing, onAddPoint }: { isDrawing: boolean; onAddPoint: (p: LatLng) => void }) {
  const map = useMap();
  // MapContainer props are creation-time only, so toggle double-click zoom on the live map.
  useEffect(() => {
    if (isDrawing) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
  }, [isDrawing, map]);
  useMapEvents({
    click(e) {
      if (isDrawing) onAddPoint({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

function useThemeColors() {
  const [c, setC] = useState({ draw: "#22c55e", view: "#facc15", edge: "#ffffff" });
  useEffect(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string, f: string) => cs.getPropertyValue(n).trim() || f;
    // Dark primary is hard to see on satellite imagery, so keep the vertex outline light.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of CSS variables on mount
    setC({ draw: v("--chart-2", v("--primary", "#22c55e")), view: v("--warning", "#facc15"), edge: v("--primary-foreground", "#ffffff") });
  }, []);
  return c;
}

export default function MapView({ points, onAddPoint, isDrawing, center, viewPoints }: MapViewProps) {
  const colors = useThemeColors();
  const GREEN = colors.draw;
  return (
    <>
    <style>{"@media (pointer:coarse){.leaflet-touch .leaflet-bar a{width:44px;height:44px;line-height:44px}.leaflet-touch .leaflet-control-zoom a{font-size:22px}}"}</style>
    <MapContainer center={center} zoom={15} aria-label="Field map. Tap to place boundary corners while drawing." className={`h-full w-full ${isDrawing ? "cursor-crosshair" : ""}`} zoomControl>
      <TileLayer
        attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
      />
      {viewPoints && viewPoints.length >= 3 && (
        <Polygon positions={viewPoints.map((p) => [p.lat, p.lng])} pathOptions={{ color: colors.view, fillColor: colors.view, fillOpacity: 0.25, weight: 3, interactive: false }} />
      )}
      {points.length > 0 && (
        <>
          <Polygon
            positions={points.map((p) => [p.lat, p.lng])}
            pathOptions={{ color: GREEN, fillColor: GREEN, fillOpacity: 0.3, weight: 3, interactive: false, dashArray: isDrawing ? "5, 10" : undefined }}
          />
          {points.map((p, i) => (
            <CircleMarker key={i} center={[p.lat, p.lng]} radius={7} pathOptions={{ color: colors.edge, fillColor: GREEN, fillOpacity: 1, weight: 2, interactive: false }} />
          ))}
        </>
      )}
      <MapController center={center} viewPoints={viewPoints} />
      <DrawingLayer isDrawing={isDrawing} onAddPoint={onAddPoint} />
    </MapContainer>
    </>
  );
}
