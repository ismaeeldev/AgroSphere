"use client";

import React, { useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Clock, MapPin, ShieldCheck, Star, User, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { formatDistanceAndTime } from "@/lib/locationUtils";
import { AVAILABILITY_DOT, AVAILABILITY_LABEL, type NearbyOfficer } from "@/lib/nearby-help/shared";
import { OfficerAvatar } from "@/components/storefront/nearby-help/OfficerAvatar";
import { RevealContact } from "@/components/storefront/nearby-help/RevealContact";

// Module 10.3 - the officer panel. lg+ : a side panel over the map. Below lg : a shadcn-style Sheet with
// side="bottom" (max-h-[70vh], drag-handle bar, default 50vh, expandable to 70vh by dragging the handle up,
// dismissed by dragging it down or Escape / overlay click, all via the Radix-style Dialog primitive).

function subscribeLg(cb: () => void) {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const useIsDesktop = () =>
  useSyncExternalStore(subscribeLg, () => window.matchMedia("(min-width: 1024px)").matches, () => false);

function OfficerDetails({ officer, distanceKm }: { officer: NearbyOfficer; distanceKm: number | null }) {
  const metrics = distanceKm !== null ? formatDistanceAndTime(distanceKm).split("•") : null;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-4">
        <div className="relative">
          <OfficerAvatar name={officer.name} image={officer.image} className="h-16 w-16 text-lg" />
          <span
            title={AVAILABILITY_LABEL[officer.availability]}
            className={`absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-background ${AVAILABILITY_DOT[officer.availability]}`}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col pr-12">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-xl font-black text-foreground">{officer.name}</h2>
            {officer.isVerified && (
              <span data-testid="verified-badge" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary/10 px-2 py-0.5 text-xs font-bold text-primary-mid">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verified
              </span>
            )}
          </div>
          <p className="text-sm font-bold text-muted-foreground">
            {officer.role}
            {officer.experience ? ` • ${officer.experience}` : ""}
          </p>
          <div className="mt-1 flex items-center gap-1 text-sm">
            {officer.reviewsCount > 0 ? (
              <>
                <Star className="h-3.5 w-3.5 fill-accent text-accent" aria-hidden="true" />
                <span className="font-bold">{officer.rating.toFixed(1)}</span>
                <span className="text-xs text-muted-foreground">({officer.reviewsCount} reviews)</span>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">No reviews yet</span>
            )}
          </div>
        </div>
      </div>

      {metrics && (
        <div className="flex gap-4 rounded-2xl border border-border bg-muted/40 p-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <MapPin className="h-4 w-4 text-secondary" aria-hidden="true" />
            {metrics[0]}
          </div>
          <div className="w-px bg-border" />
          <div className="flex items-center gap-2 text-sm font-bold">
            <Clock className="h-4 w-4 text-primary-mid" aria-hidden="true" />
            {metrics[1]}
          </div>
        </div>
      )}

      {officer.specializations.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Expertise</span>
          <div className="flex flex-wrap gap-2">
            {officer.specializations.map((spec) => (
              <span key={spec} className="rounded-full border border-secondary/20 bg-secondary/10 px-3 py-1 text-xs font-bold text-primary-mid">
                {spec}
              </span>
            ))}
          </div>
        </div>
      )}

      <RevealContact key={officer.id} listingId={officer.id} officerName={officer.name} hasPhone={officer.hasPhone} hasWhatsapp={officer.hasWhatsapp} />

      <Link
        href={`/field-officers/${officer.id}`}
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-muted px-4 py-3 text-sm font-bold text-foreground outline-none transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <User className="h-4 w-4" aria-hidden="true" /> View full profile
      </Link>
    </div>
  );
}

export function BottomSheet({ expert, distanceKm, onClose }: { expert: NearbyOfficer | null; distanceKm: number | null; onClose: () => void }) {
  const isDesktop = useIsDesktop();
  const [expanded, setExpanded] = useState(false);
  const dragStart = useRef<number | null>(null);

  if (isDesktop) {
    if (!expert) return null;
    return (
      <aside
        aria-label="Field officer details"
        data-testid="officer-side-panel"
        // Sized to its content (up to the map's height) so a short profile does not leave a tall empty white card; slides in instead of popping.
        className="absolute left-10 top-8 z-[500] max-h-[calc(100%-4rem)] w-[400px] overflow-y-auto rounded-3xl border border-border bg-background p-6 shadow-2xl animate-in fade-in-0 slide-in-from-left-4 duration-300 motion-reduce:animate-none"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-4 w-4" />
        </button>
        <OfficerDetails officer={expert} distanceKm={distanceKm} />
      </aside>
    );
  }

  const onPointerDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (dragStart.current === null) return;
    const dy = e.clientY - dragStart.current;
    dragStart.current = null;
    if (dy < -40) setExpanded(true);
    else if (dy > 40) {
      if (expanded) setExpanded(false);
      else onClose();
    }
  };

  return (
    <Sheet
      open={!!expert}
      onOpenChange={(open) => {
        if (!open) {
          setExpanded(false);
          onClose();
        }
      }}
    >
      <SheetContent
        side="bottom"
        data-testid="officer-bottom-sheet"
        style={{ height: expanded ? "70vh" : "50vh" }}
        className="z-[1000] gap-0 transition-[height] duration-200 motion-reduce:transition-none"
        overlayClassName="z-[999]"
      >
        <div
          role="presentation"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (dragStart.current = null)}
          className="flex h-8 shrink-0 cursor-grab touch-none items-start justify-center active:cursor-grabbing"
        >
          <div data-testid="sheet-drag-handle" className="mx-auto mt-2 h-1 w-10 rounded-full bg-muted-foreground/40" />
        </div>
        <SheetTitle className="sr-only">{expert?.name ?? "Field officer"}</SheetTitle>
        <SheetDescription className="sr-only">Field officer details and contact options</SheetDescription>
        <div className="flex-1 overflow-y-auto px-5 pb-24 pt-2 lg:pb-6">
          {expert && <OfficerDetails officer={expert} distanceKm={distanceKm} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}
