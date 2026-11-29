"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextLineSkeleton } from "@/components/shared/LoadingSkeleton";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  SEVERITY_HINTS,
  SEVERITY_LABELS,
  SEVERITY_LEVELS,
  type SeverityInput,
  type SeverityLevel,
} from "@/lib/dosage/shared";
import { MultiplierInput, multiplierError } from "./MultiplierInput";

type Draft = Record<SeverityLevel, string>;

function toDraft(s: SeverityInput): Draft {
  return { low: String(s.low), moderate: String(s.moderate), severe: String(s.severe) };
}

// Module 9.3 (SRS 3.8.3) - exactly three fixed rows, always. The level name is plain text (no
// input styling); only the multiplier value is editable. There is deliberately no add/remove
// control and no list data structure behind this page.
export function SeverityClient() {
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard/dosage-calculator/severity", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.severity) throw new Error("load_failed");
      const d = toDraft(body.severity as SeverityInput);
      setSaved(d);
      setDraft(d);
      setLoadError(false);
    } catch {
      setLoadError(true);
      toast.error("Could not load severity multipliers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const dirty = !!draft && !!saved && SEVERITY_LEVELS.some((l) => Number(draft[l]) !== Number(saved[l]));
  const hasError = !!draft && SEVERITY_LEVELS.some((l) => multiplierError(draft[l]));

  async function save() {
    if (!draft || savingRef.current) return;
    setTouched(true);
    if (hasError) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/dosage-calculator/severity", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ low: Number(draft.low), moderate: Number(draft.moderate), severe: Number(draft.severe) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      const d = toDraft(body.severity as SeverityInput);
      setSaved(d);
      setDraft(d);
      setTouched(false);
      toast.success("Severity multipliers saved.");
    } catch (err) {
      // fetch() rejects with a TypeError on a network failure; surface that specifically. API errors
      // (parseApiError objects, not Error instances) keep their human message.
      toast.error(
        err instanceof TypeError
          ? "Could not reach the server. Your changes were not saved — check your connection and try again."
          : apiErrorMessage(err, "Could not save severity multipliers.")
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Card className="max-w-2xl overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
      <CardHeader className="border-b border-border/60 bg-muted/20 pb-4">
        <CardTitle className="text-base font-semibold tracking-tight text-foreground">Severity multipliers</CardTitle>
        <CardDescription className="text-xs leading-relaxed text-muted-foreground">
          Three fixed infestation levels. You can change each multiplier (0.1 to 5.0) but not add, remove or rename a level.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 pt-5">
        {loadError && !loading && !draft && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
            <span>Could not load severity multipliers. Check your connection and try again.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void load()} className="rounded-lg border-border/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              Retry
            </Button>
          </div>
        )}
        <ul className="flex flex-col divide-y divide-border/60 rounded-xl border border-border/80 bg-muted/15 px-4 shadow-2xs" aria-label="Severity levels">
          {SEVERITY_LEVELS.map((level) => (
            <li key={level} data-testid="severity-row" className="flex min-h-[4.25rem] items-center justify-between gap-4 py-3.5">
              {loading || !draft ? (
                <>
                  <TextLineSkeleton width="w-24" />
                  <TextLineSkeleton width="w-16" />
                </>
              ) : (
                <>
                  <div className="flex min-h-9 flex-col justify-center">
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <span
                        aria-hidden="true"
                        className={
                          level === "low"
                            ? "size-2 rounded-full bg-success"
                            : level === "moderate"
                              ? "size-2 rounded-full bg-warning"
                              : "size-2 rounded-full bg-destructive"
                        }
                      />
                      {SEVERITY_LABELS[level]}
                    </span>
                    <span className="mt-0.5 text-xs text-muted-foreground">{SEVERITY_HINTS[level]}</span>
                  </div>
                  <div className="w-24 shrink-0 sm:w-28">
                    <MultiplierInput
                      id={`severity-${level}`}
                      ariaLabel={`${SEVERITY_LABELS[level]} multiplier`}
                      value={draft[level]}
                      onChange={(v) => {
                        setDraft({ ...draft, [level]: v });
                        setTouched(true);
                      }}
                      showError={touched}
                    />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button
            onClick={() => void save()}
            disabled={loading || saving || !dirty}
            className="rounded-xl shadow-xs transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
