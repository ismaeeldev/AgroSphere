"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { toast } from "sonner";
import { Loader2, ShieldAlert } from "lucide-react";
import { DiagnoseUploadZone } from "./DiagnoseUploadZone";
import { DiagnoseErrorCard, DiagnoseMessage, DiagnoseResultAbove, DiagnoseResultBelow } from "./DiagnoseResult";
import { DIAGNOSIS_MAX_IMAGE_BYTES } from "@/lib/diagnosis/config";
import { prepareDiagnosisImage, rawPhotoTooLarge, stillTooLarge } from "@/lib/diagnosis/downscale";
import { ANALYZING_STAGES, createScanAbort, diagnoseErrorKind, diagnoseFailureMessage, type DiagnoseErrorKind, scanThrownMessage, shouldShowDisclaimer, validateClientFile } from "@/lib/diagnosis/client-state";
import { DIAGNOSIS_DISCLAIMER_STORAGE_KEY, DIAGNOSIS_DISCLAIMER_TEXT } from "@/lib/diagnosis/config";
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
  | { kind: "error"; message: string; errorKind: DiagnoseErrorKind };

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function DiagnoseClient({ cta, capMessage = null }: { cta: FieldOfficerCta; capMessage?: string | null }) {
  // null until mounted: avoids a server/client mismatch and a flash of the wrong gate state.
  const [needsDisclaimer, setNeedsDisclaimer] = useState<boolean | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [fileError, setFileError] = useState<string | null>(null);
  const [stage, setStage] = useState(0);
  const previewRef = useRef<string | null>(null);
  const abortRef = useRef<{ cancel: () => void } | null>(null);
  const submittingRef = useRef(false);
  const regionRef = useRef<HTMLDivElement>(null);
  const focusKeyRef = useRef<string | null>(null);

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
      abortRef.current?.cancel();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  // Keyboard/screen-reader users: the control they just used unmounts (disclaimer button, upload buttons, result
  // actions), so move focus to the stage container whenever the visible step changes (not on first paint).
  const stepKey = needsDisclaimer === null ? null : needsDisclaimer ? "gate" : phase.kind;
  useEffect(() => {
    if (focusKeyRef.current !== null && stepKey !== null && stepKey !== focusKeyRef.current) regionRef.current?.focus({ preventScroll: false });
    if (stepKey !== null) focusKeyRef.current = stepKey;
  }, [stepKey]);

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
    if (submittingRef.current) return; // two drops in one tick must not send two paid scans
    // F-2740: type/empty checks on the raw photo, then shrink it in the browser; only the shrunk file is held to the server limit.
    const problem = validateClientFile({ type: file.type, size: rawPhotoTooLarge(file.size) ? Infinity : Math.min(file.size, DIAGNOSIS_MAX_IMAGE_BYTES) });
    if (problem) {
      setFileError(problem);
      return;
    }
    submittingRef.current = true;
    setFileError(null);
    const prepared = await prepareDiagnosisImage(file);
    if (stillTooLarge(prepared)) {
      submittingRef.current = false;
      setFileError(validateClientFile({ type: prepared.type, size: prepared.size }));
      return;
    }
    file = prepared;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const previewUrl = URL.createObjectURL(file);
    previewRef.current = previewUrl;
    setStage(0);
    setPhase({ kind: "analyzing", previewUrl });

    const scan = createScanAbort(70_000);
    abortRef.current = scan;
    const form = new FormData();
    form.set("image", file);
    form.set("disclaimerAcknowledged", "true");
    try {
      const res = await fetch("/api/diagnose", { method: "POST", body: form, signal: scan.signal });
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
      const message = diagnoseFailureMessage(res.status, body);
      setPhase({ kind: "error", message, errorKind: diagnoseErrorKind(res.status, body) });
      toast.error(message);
    } catch (err) {
      if (scan.signal.aborted && !scan.timedOut()) return; // unmounted
      const message = scanThrownMessage(scan, err);
      setPhase({ kind: "error", message, errorKind: "generic" });
      toast.error(message);
    } finally {
      scan.done();
      submittingRef.current = false;
    }
  }

  const busy = phase.kind === "analyzing";

  return (
    <div className="min-h-svh pt-28 pb-24 pb-chatbot-safe">
      <PageBanner eyebrow="Photo diagnosis" title={<>Diagnose a <span className="text-secondary">crop problem</span></>} intro={<>Photograph the affected leaf or plant. We will suggest what it may be and, when we are confident enough, which of this store&apos;s products can help.</>} />
      <div className="mx-auto w-full max-w-3xl px-4">

      {/* Single live region: announces analyzing -> done without moving focus. */}
      <div aria-live="polite" className="sr-only">
        {phase.kind === "analyzing" && "Analyzing your photo"}
        {phase.kind === "above" && "Diagnosis ready"}
        {phase.kind === "below" && "Diagnosis ready, lower confidence"}
        {phase.kind === "error" && "The scan could not be completed"}
      </div>

      <div ref={regionRef} tabIndex={-1} className="outline-none">
      {needsDisclaimer === null && <div className="mb-7 h-[22rem] w-full animate-pulse rounded-3xl bg-muted motion-reduce:animate-none" aria-hidden="true" />}

      {needsDisclaimer === true && (
        <section aria-labelledby="diag-disclaimer-title" className="mb-7 flex min-h-[22rem] flex-col items-center justify-center gap-4 rounded-3xl border border-border bg-card p-6 text-center">
          <ShieldAlert className="size-10 text-warning-ink" aria-hidden="true" />
          <h2 id="diag-disclaimer-title" className="text-lg font-semibold text-foreground">Before you scan</h2>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{DIAGNOSIS_DISCLAIMER_TEXT}</p>
          <button
            type="button"
            onClick={acknowledge}
            className={`inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 motion-reduce:transition-none ${FOCUS_RING}`}
          >
            I understand
          </button>
        </section>
      )}

      {needsDisclaimer === false && (
        <>
          {phase.kind === "idle" && capMessage && (
            <p role="status" className="mb-4 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground"><DiagnoseMessage message={capMessage} /></p>
          )}
          {phase.kind === "idle" && <DiagnoseUploadZone onFile={(f) => void onFile(f)} error={fileError} disabled={busy || !!capMessage} />}

          {phase.kind === "analyzing" && (
            <div className="flex min-h-[22rem] flex-col items-center justify-center gap-5 rounded-3xl border border-border bg-card p-6">
              <div className="relative size-48 overflow-hidden rounded-2xl border border-border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={phase.previewUrl} alt="The photo you uploaded" className="size-full object-cover" />
                <div className="absolute inset-0 flex items-center justify-center bg-background/55">
                  <Loader2 className="size-9 animate-spin text-primary-ink motion-reduce:animate-none" aria-hidden="true" />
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
          {phase.kind === "error" && <DiagnoseErrorCard message={phase.message} errorKind={phase.errorKind} cta={cta} onReset={reset} />}
        </>
      )}
      </div>
      </div>
    </div>
  );
}
