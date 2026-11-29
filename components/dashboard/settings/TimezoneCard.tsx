"use client";

import { useEffect, useMemo, useState } from "react";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { Skeleton } from "@/components/ui/skeleton";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";

// Tenant.timezone - decides which local day/month a sale lands on in Finance, Dashboard Home and order date filters.
function listZones(): string[] {
  try {
    const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    const zones = fn ? fn("timeZone") : [];
    if (zones.length > 0) return zones.includes("UTC") ? zones : ["UTC", ...zones];
  } catch {
    /* fall through */
  }
  return ["UTC"];
}

export function TimezoneCard() {
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  const [saved, setSaved] = useState("UTC");
  const [value, setValue] = useState("UTC");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const zones = useMemo(() => listZones(), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/dashboard/settings/timezone");
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (cancelled) return;
        setSaved(body.timezone);
        setValue(body.timezone);
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/settings/timezone", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: value }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setSaved(body.timezone);
      const msg = `Store timezone set to ${body.timezone}`;
      setStatus(msg);
      toast.success(msg);
    } catch (err) {
      const msg = apiErrorMessage(err, "Couldn't save the timezone - try again.");
      setStatus(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormSectionCard
      id="store-timezone"
      title="Store timezone"
      description="Finance reports, the dashboard revenue card and order date filters group sales by days and months in this timezone."
    >
        {state === "loading" && <Skeleton className="h-11 w-full" />}
        {state === "error" && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load this setting - refresh the page to try again.
          </p>
        )}
        {state === "ready" && (
          <form className="flex flex-col gap-3 sm:flex-row sm:items-center" onSubmit={(e) => { e.preventDefault(); if (!saving && value !== saved) void save(); }}>
            <UnsavedChangesGuard dirty={value !== saved && !saving} />
            <label className="sr-only" htmlFor="tenant-timezone">
              Store timezone
            </label>
            <NativeSelect
              id="tenant-timezone"
              value={value}
              disabled={saving}
              onChange={(e) => setValue(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-border/80 bg-background/80 px-3 text-sm font-medium shadow-2xs transition-colors motion-reduce:transition-none focus:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:max-w-sm"
            >
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </NativeSelect>
            <Button type="submit" loading={saving} disabled={value === saved} className="min-h-11 rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none">
              Save timezone
            </Button>
          </form>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {status}
        </span>
    </FormSectionCard>
  );
}
