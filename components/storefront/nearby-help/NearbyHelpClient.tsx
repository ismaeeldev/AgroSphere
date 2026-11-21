"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import { List, Loader2, Map as MapIcon, MapPin, MapPinOff, Navigation, Search, ShieldCheck } from "lucide-react";
import { calculateDistance } from "@/lib/locationUtils";
import DynamicMap from "@/components/storefront/map/DynamicMap";
import { BottomSheet } from "@/components/storefront/map/BottomSheet";
import { OfficerAvatar } from "@/components/storefront/nearby-help/OfficerAvatar";
import type { NearbyOfficer } from "@/lib/nearby-help/shared";

type LocState = "idle" | "requesting" | "granted" | "manual" | "browse";
type Load =
  | { status: "loading" }
  | { status: "ready"; officers: NearbyOfficer[]; tenantName: string; supportEmail: string | null }
  | { status: "error"; message: string };

export function NearbyHelpClient() {
  const { chatLive } = useStoreBrand();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [locState, setLocState] = useState<LocState>("idle");
  const [userLoc, setUserLoc] = useState<[number, number] | null>(null);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [listMode, setListMode] = useState(false);
  const autoSelected = useRef(false);

  const fetchOfficers = useCallback(async (): Promise<void> => {
    setLoad({ status: "loading" });
    // One automatic retry on a 5xx / network failure (cold start, pool timeout) before showing the error card.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/storefront/field-officers", { cache: "no-store" });
        if (res.status >= 500 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          setLoad({ status: "ready", officers: body.officers ?? [], tenantName: body.tenantName ?? "", supportEmail: body.supportEmail ?? null });
        } else if (res.status === 429) {
          setLoad({ status: "error", message: body.message ?? "Too many requests loading field officers — please try again in a moment" });
        } else {
          setLoad({ status: "error", message: "Couldn't load field officers. Please try again." });
        }
        return;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        setLoad({ status: "error", message: "Couldn't load field officers. Check your connection and try again." });
      }
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchOfficers();
  }, [fetchOfficers]);

  const officers = useMemo(() => (load.status === "ready" ? load.officers : []), [load]);

  const withDistance = useMemo(() => {
    if (!userLoc) return officers;
    return officers.map((o) => ({ ...o, distance: calculateDistance(userLoc[0], userLoc[1], o.lat, o.lng) }));
  }, [officers, userLoc]);

  const active = useMemo(() => withDistance.find((o) => o.id === activeId) ?? null, [withDistance, activeId]);

  // Auto-select the nearest listing once a location is known. Every returned listing is isActive = true, so
  // "nearest available" is simply the nearest. Runs once (closing the panel must not re-open it) and is a
  // no-op for an empty set.
  useEffect(() => {
    if (!userLoc || withDistance.length === 0 || autoSelected.current) return;
    autoSelected.current = true;
    const nearest = [...withDistance].sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    const t = setTimeout(() => setActiveId(nearest.id), 600);
    return () => {
      clearTimeout(t);
      autoSelected.current = false;
    };
  }, [userLoc, withDistance]);

  const centroid = useMemo<[number, number]>(() => {
    if (officers.length === 0) return [30, 70];
    return [officers.reduce((s, o) => s + o.lat, 0) / officers.length, officers.reduce((s, o) => s + o.lng, 0) / officers.length];
  }, [officers]);

  const enableLocation = () => {
    setLocState("requesting");
    setDenied(null);
    if (!navigator.geolocation) {
      setDenied("Your browser can't share its location.");
      setLocState("manual");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        autoSelected.current = false;
        setUserLoc([pos.coords.latitude, pos.coords.longitude]);
        setPlaceLabel(null);
        setLocState("granted");
      },
      (err) => {
        setDenied(err.code === 1 ? "Location access was blocked." : "We couldn't find your location.");
        setLocState("manual");
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const searchPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (searching) return; // Enter pressed again while a lookup is running
    const q = query.trim();
    if (q.length < 2) {
      setSearchError("Enter a city, town or village name.");
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error("nominatim " + res.status);
      const rows = (await res.json()) as { lat: string; lon: string; display_name: string }[];
      const lat = Array.isArray(rows) && rows[0] ? parseFloat(rows[0].lat) : NaN;
      const lon = Array.isArray(rows) && rows[0] ? parseFloat(rows[0].lon) : NaN;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        setSearchError("We couldn't find that place. Try a nearby city, or browse all officers below.");
      } else {
        autoSelected.current = false;
        setUserLoc([lat, lon]);
        setPlaceLabel(rows[0].display_name.split(",")[0]);
        setLocState("granted");
      }
    } catch {
      setSearchError("Place search isn't available right now. You can browse all officers below.");
    } finally {
      setSearching(false);
    }
  };

  // One wrapper for loading / error / empty / location gate so the page never changes width between states (no CLS).
  const shell = "mx-auto flex min-h-svh w-full max-w-2xl flex-col items-center gap-6 p-6 pt-28";
  const card = "w-full rounded-3xl border border-border bg-card p-8 text-center shadow-xl";

  if (load.status === "loading") {
    return (
      <div className={shell} role="status" aria-live="polite" data-testid="nearby-loading">
        <div className={card}>
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-muted">
            <Loader2 className="h-9 w-9 animate-spin text-secondary motion-reduce:animate-none" aria-hidden="true" />
          </div>
          <h1 className="mb-6 text-lg font-semibold text-muted-foreground">Finding field officers...</h1>
          <div className="mx-auto mb-3 h-8 w-3/4 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
          <div className="mx-auto h-14 w-full animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
        </div>
      </div>
    );
  }

  if (load.status === "error") {
    return (
      <div className={shell}>
        <div className={card} role="alert" data-testid="nearby-error">
          <h1 className="mb-6 text-lg font-semibold text-foreground">{load.message}</h1>
          <button type="button" onClick={() => void fetchOfficers()} className="rounded-xl bg-primary px-6 py-3 font-bold text-primary-foreground outline-none hover:bg-primary-mid focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            Try again
          </button>
        </div>
      </div>
    );
  }

  // Thin-density empty state: this tenant's own listings only, never another tenant's.
  if (officers.length === 0) {
    return (
      <div className={shell}>
        <div className={card} data-testid="nearby-empty">
          <MapPinOff aria-hidden="true" className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
          <h1 className="mb-2 text-xl font-bold text-foreground">No verified field officers near you yet</h1>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">This store has not listed any field officers in your area. In the meantime you can browse the catalog{chatLive ? " or ask our AI assistant" : ""}.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {chatLive && <Link href="/chatbot" className="inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-md transition-all duration-300 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Ask the AI assistant</Link>}
            <Link href="/products" className="inline-flex h-11 items-center rounded-full border border-border px-6 text-sm font-semibold text-foreground transition-all duration-300 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">Browse products</Link>
          </div>
          {load.supportEmail && (
            <a
              data-testid="nearby-support-link"
              href={`mailto:${load.supportEmail}`}
              className="mt-4 inline-block rounded-xl border border-border px-5 py-2.5 text-sm font-bold text-primary-ink outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Contact {load.tenantName || "the store"} directly
            </a>
          )}
        </div>
      </div>
    );
  }

  // Location not known yet: permission prompt, then (denied / unavailable) manual entry + browse-all.
  if (locState !== "granted") {
    const browsing = locState === "browse";
    return (
      <div className={shell}>
        <div className={card} data-testid="nearby-location-gate">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-border bg-muted">
            {locState === "requesting" ? <Loader2 className="h-9 w-9 animate-spin text-secondary" aria-hidden="true" /> : <MapPin className="h-9 w-9 text-secondary" aria-hidden="true" />}
          </div>
          <h1 className="mb-3 text-2xl font-black tracking-tight text-foreground">Find experts near your farm</h1>
          {denied ? (
            <p role="status" data-testid="nearby-denied" className="mb-4 font-medium text-muted-foreground">
              {denied} Enter your city below, or browse every officer.
            </p>
          ) : (
            <p className="mb-6 font-medium leading-relaxed text-muted-foreground">
              Allow location access to connect with trusted crop specialists and field officers in your area.
            </p>
          )}
          {!denied && (
            <button
              type="button"
              onClick={enableLocation}
              disabled={locState === "requesting"}
              className="flex w-full items-center justify-center gap-3 rounded-2xl bg-primary py-4 text-lg font-black text-primary-foreground outline-none transition-colors hover:bg-primary-mid focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70"
            >
              {locState === "requesting" ? "Locating..." : <>Enable Location <Navigation className="h-5 w-5" aria-hidden="true" /></>}
            </button>
          )}
          <form onSubmit={searchPlace} className="mt-5 flex gap-2" role="search">
            <label htmlFor="nearby-place" className="sr-only">City or village</label>
            <input
              id="nearby-place"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="City or village"
              className="min-w-0 flex-1 min-h-11 rounded-xl border border-border bg-background px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button type="submit" disabled={searching} className="inline-flex items-center gap-2 rounded-xl border border-border px-4 py-3 text-sm font-bold text-primary-ink outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
              Search
            </button>
          </form>
          {searchError && <p role="alert" className="mt-2 text-left text-sm text-destructive">{searchError}</p>}
          <button
            type="button"
            onClick={() => setLocState(browsing ? "idle" : "browse")}
            className="mt-5 rounded-lg px-3 py-2 text-sm font-bold uppercase tracking-widest text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {browsing ? "Hide list" : `Browse all officers (${officers.length})`}
          </button>
        </div>

        {browsing && (
          <ul className="grid w-full gap-3" data-testid="nearby-browse-list">
            {officers.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/field-officers/${o.id}`}
                  className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <OfficerAvatar name={o.name} image={o.image} className="h-12 w-12 text-sm" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 font-bold text-foreground">
                      <span className="truncate">{o.name}</span>
                      {o.isVerified && <ShieldCheck className="h-4 w-4 shrink-0 text-secondary" aria-label="Verified" />}
                    </span>
                    <span className="truncate text-sm text-muted-foreground">{o.role}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Map experience, with a text/list equivalent (Module 14.7: a Leaflet canvas is not screen-reader navigable) built from the
  // SAME withDistance data as the map markers.
  const sorted = [...withDistance].sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  return (
    <div className="fixed inset-0 flex flex-col bg-background pt-20" data-testid="nearby-map-view">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 sm:px-6">
        <h1 className="text-lg font-bold text-foreground">Field officers near {placeLabel ?? "you"}</h1>
        <button
          type="button"
          onClick={() => setListMode((v) => !v)}
          aria-pressed={listMode}
          data-testid="nearby-list-toggle"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {listMode ? <MapIcon className="h-4 w-4" aria-hidden="true" /> : <List className="h-4 w-4" aria-hidden="true" />}
          {listMode ? "Map view" : "List view"}
        </button>
      </div>
      {listMode ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6" data-testid="nearby-officer-list">
          <ul className="mx-auto grid max-w-2xl gap-3">
            {sorted.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4">
                <OfficerAvatar name={o.name} image={o.image} className="h-12 w-12 text-sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5 font-bold text-foreground">
                    <span className="truncate">{o.name}</span>
                    {o.isVerified && <ShieldCheck className="h-4 w-4 shrink-0 text-secondary" aria-label="Verified" />}
                  </span>
                  <span className="truncate text-sm text-muted-foreground">{o.role}</span>
                  {typeof o.distance === "number" && <span className="text-sm font-medium text-foreground">{o.distance.toFixed(1)} km away</span>}
                </span>
                <Link
                  href={`/field-officers/${o.id}`}
                  className="inline-flex min-h-11 items-center rounded-xl border border-border px-4 text-sm font-bold text-primary-ink outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  View profile<span className="sr-only">: {o.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="relative z-0 h-full w-full flex-1 px-4 pb-4 sm:px-6">
          <DynamicMap userLocation={userLoc} fallbackCenter={centroid} experts={withDistance} activeExpert={active} onSelectExpert={(o) => setActiveId(o.id)} isFallback={false} />
          <BottomSheet expert={active} distanceKm={active?.distance ?? null} onClose={() => setActiveId(null)} />
        </div>
      )}
    </div>
  );
}
