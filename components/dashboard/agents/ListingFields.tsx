"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Crosshair, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { AVAILABILITY_LABELS, AVAILABILITY_VALUES, type AgentField, type OfficerAvailabilityValue } from "@/lib/agents/shared";

export const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export interface ListingFormValues {
  role: string;
  lat: string;
  lng: string;
  availability: OfficerAvailabilityValue;
}

export const EMPTY_LISTING_VALUES: ListingFormValues = { role: "", lat: "", lng: "", availability: "available" };

interface Props {
  values: ListingFormValues;
  onChange: (next: ListingFormValues) => void;
  error: { field: AgentField; message: string } | null;
  onClearError: (field: AgentField) => void;
  idPrefix: string;
  autoFocusRole?: boolean;
}

/** The tenant-specific OfficerTenantListing fields. Shared by Add (step 3) and Edit — and the ONLY
 *  fields the Edit dialog exposes: nothing here writes the shared Officer identity. */
export function ListingFields({ values, onChange, error, onClearError, idPrefix, autoFocusRole }: Props) {
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const availId = useId();
  // Latest values for the async geolocation callback (avoids overwriting fields typed while locating).
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  });
  const err = (f: AgentField) => (error?.field === f ? error.message : null);
  const cls = (f: AgentField) => cn(FOCUS_RING, err(f) && "border-destructive");

  function useMyLocation() {
    if (!navigator.geolocation) {
      setGeoMessage("Your browser can't share a location — enter the coordinates instead.");
      return;
    }
    setLocating(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange({ ...valuesRef.current, lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) });
        onClearError("lat");
        onClearError("lng");
        setLocating(false);
      },
      () => {
        setGeoMessage("Couldn't get your location — enter the coordinates instead.");
        setLocating(false);
      },
      { timeout: 8000 }
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-role`}>Role at your company</Label>
        <Input
          id={`${idPrefix}-role`}
          value={values.role}
          autoFocus={autoFocusRole}
          maxLength={80}
          placeholder="e.g. Senior Agronomist"
          onChange={(e) => {
            onChange({ ...values, role: e.target.value });
            onClearError("role");
          }}
          aria-invalid={!!err("role") || undefined}
          aria-describedby={err("role") ? `${idPrefix}-role-err` : undefined}
          className={cls("role")}
        />
        {err("role") && (
          <p id={`${idPrefix}-role-err`} className="text-sm text-destructive">
            {err("role")}
          </p>
        )}
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Coverage area (centre point)</legend>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-lat`} className="text-xs text-muted-foreground">
              Latitude
            </Label>
            <Input
              id={`${idPrefix}-lat`}
              inputMode="decimal"
              value={values.lat}
              placeholder="31.5204"
              onChange={(e) => {
                onChange({ ...values, lat: e.target.value });
                onClearError("lat");
              }}
              aria-invalid={!!err("lat") || undefined}
              aria-describedby={err("lat") ? `${idPrefix}-lat-err` : undefined}
              className={cls("lat")}
            />
            {err("lat") && (
              <p id={`${idPrefix}-lat-err`} className="text-sm text-destructive">
                {err("lat")}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-lng`} className="text-xs text-muted-foreground">
              Longitude
            </Label>
            <Input
              id={`${idPrefix}-lng`}
              inputMode="decimal"
              value={values.lng}
              placeholder="74.3587"
              onChange={(e) => {
                onChange({ ...values, lng: e.target.value });
                onClearError("lng");
              }}
              aria-invalid={!!err("lng") || undefined}
              aria-describedby={err("lng") ? `${idPrefix}-lng-err` : undefined}
              className={cls("lng")}
            />
            {err("lng") && (
              <p id={`${idPrefix}-lng-err`} className="text-sm text-destructive">
                {err("lng")}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={useMyLocation}
          disabled={locating}
          className={cn("inline-flex w-fit items-center gap-1.5 rounded-sm text-xs text-primary underline-offset-4 hover:underline disabled:opacity-60", FOCUS_RING)}
        >
          {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />}
          Use my current location
        </button>
        {geoMessage && (
          <p role="status" className="text-xs text-muted-foreground">
            {geoMessage}
          </p>
        )}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <span id={availId} className="text-sm font-medium">
          Availability
        </span>
        <div role="radiogroup" aria-labelledby={availId} className="inline-flex w-full rounded-lg border p-0.5 sm:w-fit">
          {AVAILABILITY_VALUES.map((a) => {
            const selected = values.availability === a;
            return (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onKeyDown={(e) => {
                  const i = AVAILABILITY_VALUES.indexOf(a);
                  const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
                  if (!d) return;
                  e.preventDefault();
                  const next = AVAILABILITY_VALUES[(i + d + AVAILABILITY_VALUES.length) % AVAILABILITY_VALUES.length];
                  onChange({ ...values, availability: next });
                  (e.currentTarget.parentElement?.querySelector(`[data-av="${next}"]`) as HTMLElement | null)?.focus();
                }}
                data-av={a}
                onClick={() => onChange({ ...values, availability: a })}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-sm transition-colors sm:flex-none",
                  selected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                  FOCUS_RING
                )}
              >
                {AVAILABILITY_LABELS[a]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
