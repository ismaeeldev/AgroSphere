"use client";

import { useEffect, useRef, useState } from "react";
import { Crosshair, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/dashboard/ui/Field";
import { RadioGroup } from "@/components/dashboard/ui/ChoiceFields";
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
  // Latest values for the async geolocation callback (avoids overwriting fields typed while locating).
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  });
  const err = (f: AgentField) => (error?.field === f ? error.message : null);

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
    <div className="flex flex-col gap-5">
      <Field label="Role at your company" error={err("role")}>
        {(p) => (
          <Input
            {...p}
            value={values.role}
            autoFocus={autoFocusRole}
            maxLength={80}
            placeholder="e.g. Senior Agronomist"
            onChange={(e) => {
              onChange({ ...values, role: e.target.value });
              onClearError("role");
            }}
            className={FOCUS_RING}
          />
        )}
      </Field>

      <fieldset className="flex flex-col gap-3.5 rounded-xl border border-border/70 bg-muted/15 p-3.5 shadow-2xs">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Coverage area (centre point)</legend>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <Field label="Latitude" error={err("lat")}>
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={values.lat}
                placeholder="31.5204"
                onChange={(e) => {
                  onChange({ ...values, lat: e.target.value });
                  onClearError("lat");
                }}
                className={cn("font-mono text-sm", FOCUS_RING)}
              />
            )}
          </Field>
          <Field label="Longitude" error={err("lng")}>
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={values.lng}
                placeholder="74.3587"
                onChange={(e) => {
                  onChange({ ...values, lng: e.target.value });
                  onClearError("lng");
                }}
                className={cn("font-mono text-sm", FOCUS_RING)}
              />
            )}
          </Field>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={useMyLocation} disabled={locating} className={cn("min-h-11 w-fit rounded-lg border-border/80 bg-background text-xs font-medium shadow-2xs transition-colors duration-150 hover:bg-muted/50 md:min-h-8 motion-reduce:transition-none", FOCUS_RING)}>
          {locating ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Crosshair className="size-4" aria-hidden="true" />}
          Use my current location
        </Button>
        {geoMessage && (
          <p role="status" className="text-xs text-muted-foreground">
            {geoMessage}
          </p>
        )}
      </fieldset>

      <RadioGroup
        legend="Availability"
        name={`${idPrefix}-availability`}
        orientation="horizontal"
        className="[&_label]:w-auto"
        value={values.availability}
        onValueChange={(v) => onChange({ ...values, availability: v as OfficerAvailabilityValue })}
        options={AVAILABILITY_VALUES.map((a) => ({ value: a, label: AVAILABILITY_LABELS[a] }))}
      />
    </div>
  );
}
