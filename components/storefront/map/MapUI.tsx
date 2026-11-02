"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { MapContainer, TileLayer, Marker, ZoomControl, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { NearbyOfficer as Expert } from "@/lib/nearby-help/shared";

export interface MapUIProps {
  userLocation: [number, number] | null;
  /** Used as the map centre when there is no user location (browse mode). */
  fallbackCenter: [number, number];
  experts: Expert[];
  activeExpert: Expert | null;
  onSelectExpert: (expert: Expert) => void;
  isFallback: boolean;
}

function escapeHtml(v: string) {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Custom control to handle Auto-Center
function MapController({ center, activeExpert }: { center: [number, number]; activeExpert: Expert | null }) {
  const map = useMap();
  const first = useRef(true);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // First run: place the view instantly (no fly-in over a half-loaded tile grid).
    const animate = !first.current && !reduce;
    first.current = false;
    if (activeExpert) {
      // Pan slightly lower than the marker so the bottom sheet doesn't cover it
      map.flyTo([activeExpert.lat - 0.015, activeExpert.lng], 14, { animate, duration: 1.2 });
    } else {
      map.flyTo(center, 13, { animate, duration: 1 });
    }
  }, [center, activeExpert, map]);

  return null;
}

// Icons cached per (listing, active, nearest) so unrelated re-renders never rebuild marker DOM (no ping restart / flicker).
const ICON_CACHE = new Map<string, L.DivIcon>();

export default function MapUI({ userLocation, fallbackCenter, experts, activeExpert, onSelectExpert, isFallback }: MapUIProps) {
  const center = userLocation ?? fallbackCenter;

  // Generate Custom HTML Markers for Leaflet
  const createCustomIcon = (expert: Expert, isActive: boolean, isNearest: boolean) => {
    const activeClass = isActive ? 'scale-135 z-50' : 'hover:scale-110 z-10';
    const badgeHtml = isActive && isNearest ? '<div class="absolute -top-4 whitespace-nowrap text-[10px] font-bold bg-primary text-primary-foreground px-2 py-0.5 rounded-full shadow-lg z-50 pointer-events-none animate-in fade-in slide-in-from-bottom-1">Nearest</div>' : '';
    const borderClass = isActive ? 'border-secondary shadow-[0_0_15px_var(--secondary)]' : 'border-background shadow-md';
    const dotClass = expert.availability === 'available' ? 'bg-success' : expert.availability === 'busy' ? 'bg-warning' : 'bg-destructive';

    const htmlString = '<div class="relative w-12 h-12 flex items-center justify-center transition-transform duration-300 ' + activeClass + '">' +
      badgeHtml +
      '<div class="absolute inset-0 bg-secondary rounded-full opacity-30 animate-ping" style="animation-duration: 3s;"></div>' +
      '<div class="relative w-10 h-10 rounded-full border-2 ' + borderClass + ' bg-muted overflow-hidden flex items-center justify-center text-primary font-black pointer-events-auto">' +
      escapeHtml(expert.name.charAt(0)) +
      '<div class="absolute bottom-1 right-1 w-2 h-2.5 rounded-full border border-background ' + dotClass + '"></div>' +
      '</div>' +
      '</div>';

    return L.divIcon({
      className: "custom-leaflet-icon",
      html: htmlString,
      iconSize: [48, 48],
      iconAnchor: [24, 24],
    });
  };

  // Icons are cached per (listing, active) so unrelated re-renders never rebuild marker DOM (no ping restart / flicker).
  const nearestId = useMemo(() => {
    const withD = experts.filter((e) => typeof e.distance === 'number');
    if (!userLocation || withD.length === 0) return null;
    return withD.reduce((m, e) => ((e.distance ?? 0) < (m.distance ?? 0) ? e : m)).id;
  }, [experts, userLocation]);
  const iconFor = (expert: Expert, isActive: boolean) => {
    const isNearest = nearestId === expert.id;
    const key = expert.id + (isActive ? ':a:' : ':i:') + (isNearest ? 'n:' : '') + expert.availability + expert.name;
    let icon = ICON_CACHE.get(key);
    if (!icon) { icon = createCustomIcon(expert, isActive, isNearest); ICON_CACHE.set(key, icon); }
    return icon;
  };

  const userIcon = useMemo(() => {
    return L.divIcon({
      className: "user-leaflet-icon",
      html: `
        <div class="relative w-6 h-6 flex items-center justify-center">
          <div class="absolute inset-0 bg-primary-mid rounded-full opacity-50 animate-ping"></div>
          <div class="relative w-4 h-4 rounded-full bg-primary-mid border-2 border-background shadow-md"></div>
        </div>
      `,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
  }, []);

  return (
    <div className="relative isolate z-0 w-full h-full rounded-2xl overflow-hidden shadow-inner border border-border">

      {/* Fallback Warning Overlay */}
      {isFallback && (
        <div className="absolute bottom-6 sm:top-6 sm:bottom-auto left-4 right-4 sm:left-auto sm:right-4 z-[400] bg-background/95 backdrop-blur-md px-4 py-3 rounded-xl border border-border shadow-xl flex items-center gap-3">
          <span className="text-xl" aria-hidden="true">📍</span>
          <div className="flex flex-col">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Location unavailable</span>
            <span className="text-sm font-bold text-foreground">Showing all field officers (no distances)</span>
          </div>
        </div>
      )}

      <MapContainer
        center={center}
        zoom={13}
        scrollWheelZoom={true}
        zoomControl={false}
        className="w-full h-full z-0 font-sans"
      >
        {/* Desaturated Light Tile Layer matching UI Guidelines */}
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          className="map-tiles"
        />

        <MapController center={center} activeExpert={activeExpert} />
        <ZoomControl position="bottomright" />

        {/* User Location Node */}
        {userLocation && <Marker position={userLocation} icon={userIcon} keyboard={false} />}

        {/* Expert Markers */}
        {experts.map(expert => (
          <Marker
            key={expert.id}
            position={[expert.lat, expert.lng]}
            icon={iconFor(expert, activeExpert?.id === expert.id)}
            title={`${expert.name}, ${expert.role}`}
            keyboard={true}
            eventHandlers={{
              click: () => {
                onSelectExpert(expert);
              }
            }}
          />
        ))}

      </MapContainer>

      {/* Embedded CSS for custom styling of the map to blend it into AgroSphere Theme */}
      <style dangerouslySetInnerHTML={{
        __html: `
        .leaflet-container { background: var(--muted); }
        .leaflet-tile-pane { opacity: 0.95; }
        .leaflet-tile { background: var(--muted); }
        .leaflet-bottom.leaflet-right { margin-bottom: 5.5rem; }
        @media (prefers-reduced-motion: reduce) { .custom-leaflet-icon *, .user-leaflet-icon * { animation: none !important; transition: none !important; } }
        .custom-leaflet-icon { background: transparent; border: none; }
        .custom-leaflet-icon:focus-visible { outline: 3px solid var(--ring); outline-offset: 2px; border-radius: 9999px; }
        .user-leaflet-icon { background: transparent; border: none; }
      `}} />
    </div>
  );
}
