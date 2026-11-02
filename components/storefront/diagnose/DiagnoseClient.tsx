"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { DiagnoseUploadZone } from "./DiagnoseUploadZone";
import { DiagnoseErrorCard, DiagnoseResultAbove, DiagnoseResultBelow } from "./DiagnoseResult";
import { ANALYZING_STAGES, shouldShowDisclaimer, validateClientFile } from "@/lib/diagnosis/client-state";
import { DIAGNOSIS_DISCLAIMER_STORAGE_KEY, DIAGNOSIS_DISCLAIMER_TEXT, DIAGNOSIS_MESSAGES } from "@/lib/diagnosis/config";
import type { FieldOfficerCta } from "@/lib/diagnosis/cta";
import type { DiagnosisAboveResponse, DiagnosisBelowResponse } from "@/lib/diagnosis/service";

// Module 11.3 (SRS 4.9) - the /diagnose page state machine:
//   gate (disclaimer, once per session) -> idle -> analyzing -> result(above | below) | error
// The result type is a discriminated union on belowConfidenceThreshold, so the product UI is unreachable from
// the below-threshold branch.
type Phase =
  | { kind: "idle" }
  | { kind: "analyzing"; previewUrl: string }
  | { kind: "above"; result: DiagnosisAboveResponse }
  | { kind: "below"; result: DiagnosisBelowResponse }
  | { kind: "error"; message: string };

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function DiagnoseClient({ cta }: { cta: FieldOfficerCta }) {
  // null until mounted: avoids a server/client mismatch and a flash of the wrong gate state.
  const [needsDisclaimer, setNeedsDisclaimer] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [fileError, setFileError] = useState<string | null>(null);
  const [stage, setStage] = useState(0);
  const previewRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.sessionStorage.getItem(DIAGNOSIS_DISCLAIMER_STORAGE_KEY);
    } catch {
      /* storage blocked: treat as not yet acknowledged */
    }
    const t = setTimeout(() => setNeedsDisclaimer(shouldShowDisclaimer(stored)), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (phase.kind !== "analyzing") return;
    const t = setInterval(() => setStage((s) => Math.min(s + 1, ANALYZING_STAGES.length - 1)), 2800);
    return () => clearInterval(t);
  }, [phase.kind]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  function acknowledge() {
    try {
      window.sessionStorage.setItem(DIAGNOSIS_DISCLAIMER_STORAGE_KEY, "1");
    } catch {
      /* ignore */
    }
    setNeedsDisclaimer(false);
  }

  const reset = useCallback(() => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setFileError(null);
    setPhase({ kind: "idle" });
  }, []);

  async function onFile(file: File) {
    const problem = validateClientFile(file);
    if (problem) {
      setFileError(problem);
      return;
    }
    setFileError(null);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const previewUrl = URL.createObjectURL(file);
    previewRef.current = previewUrl;
    setStage(0);
    setPhase({ kind: "analyzing", previewUrl });

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const form = new FormData();
    form.set("image", file);
    form.set("disclaimerAcknowledged", "true");
    try {
      const res = await fetch("/api/diagnose", { method: "POST", body: form, signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(70_000)]) });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.status === "complete") {
        if (body.belowConfidenceThreshold === true) {
          // Rebuilt field by field: nothing but these keys can ever enter state for a below-floor result.
          const below: DiagnosisBelowResponse = {
            status: "complete",
            requestId: String(body.requestId ?? ""),
            belowConfidenceThreshold: true,
            disease: { name: typeof body.disease?.name === "string" ? body.disease.name : null },
            treatment: body.treatment,
          };
          setPhase({ kind: "below", result: below });
        } else {
          setPhase({ kind: "above", result: body as DiagnosisAboveResponse });
        }
        return;
      }
      const message = typeof body?.message === "string" ? body.message : DIAGNOSIS_MESSAGES.vendorFailure;
      setPhase({ kind: "error", message });
    } catch (err) {
      if ((err as Error).name === "AbortError" && ctrl.signal.aborted) return;
      setPhase({ kind: "error", message: "We could not reach the server. Check your connection and try again." });
    }
  }

  const busy = phase.kind === "analyzing";

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-28 pb-chatbot-safe">
      <header className="page-rise mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Diagnose a crop problem</h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Photograph the affected leaf or plant. We will suggest what it may be and, when we are confident enough, which of this store&apos;s products can help.
        </p>
      </header>

      {/* Single live region: announces analyzing -> done without moving focus. */}
      <div aria-live="polite" className="sr-only">
        {phase.kind === "analyzing" && "Analyzing your photo"}
        {phase.kind === "above" && "Diagnosis ready"}
        {phase.kind === "below" && "Diagnosis ready, lower confidence"}
        {phase.kind === "error" && "The scan could not be completed"}
      </div>

      {needsDisclaimer === null && <div className="h-[22rem] w-full animate-pulse rounded-3xl bg-muted motion-reduce:animate-none" aria-hidden="true" />}

      {needsDisclaimer === true && (
        <section aria-labelledby="diag-disclaimer-title" className="flex min-h-[22rem] flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-card p-6 text-center">
          <ShieldAlert className="size-10 text-warning" aria-hidden="true" />
          <h2 id="diag-disclaimer-title" className="text-lg font-semibold text-foreground">Before you scan</h2>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{DIAGNOSIS_DISCLAIMER_TEXT}</p>
          <button
            type="button"
            onClick={acknowledge}
            className={`inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 motion-reduce:transition-none ${FOCUS_RING}`}
          >
            I Understand
          </button>
        </section>
      )}

      {needsDisclaimer === false && (
        <>
          {phase.kind === "idle" && <DiagnoseUploadZone onFile={(f) => void onFile(f)} error={fileError} disabled={busy} />}

          {phase.kind === "analyzing" && (
            <div className="flex min-h-[22rem] flex-col items-center justify-center gap-5 rounded-3xl border border-border bg-card p-6" role="status">
              <div className="relative size-48 overflow-hidden rounded-2xl border border-border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={phase.previewUrl} alt="The photo you uploaded" className="size-full object-cover" />
                <div className="absolute inset-0 flex items-center justify-center bg-background/55">
                  <Loader2 className="size-9 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                </div>
              </div>
              <div className="text-center">
                <p className="text-base font-semibold text-foreground">Analyzing your photo...</p>
                <p className="mt-1 min-h-5 text-xs text-muted-foreground">{ANALYZING_STAGES[stage]}</p>
              </div>
            </div>
          )}

          {phase.kind === "above" && <DiagnoseResultAbove result={phase.result} cta={cta} onReset={reset} />}
          {phase.kind === "below" && <DiagnoseResultBelow result={phase.result} cta={cta} onReset={reset} />}
          {phase.kind === "error" && <DiagnoseErrorCard message={phase.message} cta={cta} onReset={reset} />}
        </>
      )}
    </div>
  );
}
