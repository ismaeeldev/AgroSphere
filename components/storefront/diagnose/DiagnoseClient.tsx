"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageBanner } from "@/components/storefront/layout/PageBanner";
import { toast } from "@/lib/toast";
import { Check, Loader2, LockKeyhole, ScanSearch, ShieldAlert } from "lucide-react";
import { DiagnoseUploadZone } from "./DiagnoseUploadZone";
import { DiagnoseErrorCard, DiagnoseMessage, DiagnoseResultAbove, DiagnoseResultBelow } from "./DiagnoseResult";
import { DIAGNOSIS_MAX_IMAGE_BYTES } from "@/lib/diagnosis/config";
import { prepareDiagnosisImage, rawPhotoTooLarge, stillTooLarge } from "@/lib/diagnosis/downscale";
import { ANALYZING_STAGES, createScanAbort, diagnoseErrorKind, diagnoseFailureMessage, type DiagnoseErrorKind, scanThrownMessage, shouldShowDisclaimer, validateClientFile } from "@/lib/diagnosis/client-state";
import { DIAGNOSIS_DISCLAIMER_STORAGE_KEY, DIAGNOSIS_DISCLAIMER_TEXT } from "@/lib/diagnosis/config";
import type { FieldOfficerCta } from "@/lib/diagnosis/cta";
import type { DemoGate } from "@/lib/diagnosis/demo-limit";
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

const DEMO_SIGNUP_HREF = process.env.NEXT_PUBLIC_MARKETING_URL ? `${process.env.NEXT_PUBLIC_MARKETING_URL}/get-started` : "/get-started";
const GATE_CARD = "mb-7 flex min-h-[22rem] flex-col items-center justify-center gap-4 rounded-[28px] border border-border/70 bg-gradient-to-br from-primary/8 via-card to-secondary/8 p-8 text-center shadow-xl shadow-primary/10 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 motion-reduce:animate-none";
const GATE_ICON = "flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary-ink ring-1 ring-primary/20 animate-in zoom-in-50 fade-in-0 duration-500 [animation-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none [&>svg]:size-8";
const GATE_PRIMARY = `inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground shadow-xs transition-all duration-150 hover:bg-primary/90 active:scale-[0.98] motion-reduce:transition-none ${FOCUS_RING}`;
const GATE_SECONDARY = `inline-flex min-h-11 items-center justify-center rounded-full border border-border bg-background px-8 text-sm font-semibold text-foreground transition-colors hover:bg-muted ${FOCUS_RING}`;

function DemoGateCard({ gate }: { gate: Exclude<DemoGate, { kind: "open" }> }) {
  if (gate.kind === "sign_in_required") {
    const back = encodeURIComponent("/diagnose");
    return (
      <section aria-labelledby="diag-demo-title" className={GATE_CARD}>
        <span className={GATE_ICON} aria-hidden="true"><LockKeyhole /></span>
        <h2 id="diag-demo-title" className="text-xl font-bold tracking-tight text-foreground">Sign in to try the diagnosis</h2>
        <p className="max-w-md text-sm leading-relaxed text-muted-foreground">On this demo store, the crop diagnosis is available to signed-in customers. Each account gets one free scan.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <a href={`/login?returnTo=${back}`} className={GATE_PRIMARY}>Sign in</a>
          <a href={`/signup?returnTo=${back}`} className={GATE_SECONDARY}>Create an account</a>
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="diag-demo-title" className={GATE_CARD}>
      <span className={GATE_ICON} aria-hidden="true"><ScanSearch /></span>
      <h2 id="diag-demo-title" className="text-xl font-bold tracking-tight text-foreground">You have used your free demo scan</h2>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">The demo store allows one diagnosis per account. Your scan was saved on {new Date(gate.usedAt).toLocaleDateString("en", { dateStyle: "medium" })}{gate.disease ? <>, and it suggested: {gate.disease}</> : null}. Demo accounts are reset daily, so a new scan becomes available after the reset.</p>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">Want diagnosis for your own store? Set up your own AgroSphere store.</p>
      <a href={DEMO_SIGNUP_HREF} className={GATE_PRIMARY}>Get your own store</a>
    </section>
  );
}

export function DiagnoseClient({ cta, capMessage = null, demoGate = null, banner }: { cta: FieldOfficerCta; capMessage?: string | null; demoGate?: DemoGate | null; /** 17.10: server-rendered page header carrying the tenant copy / edit attributes; the built-in banner when absent. */ banner?: React.ReactNode }) {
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
      {banner ?? <PageBanner eyebrow="Photo diagnosis" title={<>Diagnose a <span className="text-secondary">crop problem</span></>} intro={<>Photograph the affected leaf or plant. We will suggest what it may be and, when we are confident enough, which of this store&apos;s products can help.</>} />}
      <div className="mx-auto w-full max-w-3xl px-4">

      {/* Single live region: announces analyzing -> done without moving focus. */}
      <div aria-live="polite" className="sr-only">
        {phase.kind === "analyzing" && "Analyzing your photo"}
        {phase.kind === "above" && "Diagnosis ready"}
        {phase.kind === "below" && "Diagnosis ready, lower confidence"}
        {phase.kind === "error" && "The scan could not be completed"}
      </div>

      <div ref={regionRef} tabIndex={-1} className="outline-none">
      {demoGate && demoGate.kind !== "open" && <DemoGateCard gate={demoGate} />}
      {(!demoGate || demoGate.kind === "open") && needsDisclaimer === null && <div className="mb-7 h-[22rem] w-full animate-pulse rounded-3xl bg-muted motion-reduce:animate-none" aria-hidden="true" />}

      {(!demoGate || demoGate.kind === "open") && needsDisclaimer === true && (
        <section aria-labelledby="diag-disclaimer-title" className={GATE_CARD}>
          <div className="flex size-16 items-center justify-center rounded-2xl bg-warning/15 text-warning-ink ring-1 ring-warning/30 animate-in zoom-in-50 fade-in-0 duration-500 [animation-timing-function:cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none" aria-hidden="true">
            <ShieldAlert className="size-8" />
          </div>
          <h2 id="diag-disclaimer-title" className="text-xl font-bold tracking-tight text-foreground">Before you scan</h2>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{DIAGNOSIS_DISCLAIMER_TEXT}</p>
          <button
            type="button"
            onClick={acknowledge}
            className={`inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-8 text-sm font-semibold text-primary-foreground shadow-xs transition-all duration-150 hover:bg-primary/90 hover:shadow-sm active:scale-[0.98] motion-reduce:transition-none ${FOCUS_RING}`}
          >
            I understand
          </button>
        </section>
      )}

      {(!demoGate || demoGate.kind === "open") && needsDisclaimer === false && (
        <>
          {phase.kind === "idle" && capMessage && (
            <p role="status" className="mb-4 rounded-2xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-foreground shadow-2xs backdrop-blur-xs"><DiagnoseMessage message={capMessage} /></p>
          )}
          {phase.kind === "idle" && <DiagnoseUploadZone onFile={(f) => void onFile(f)} error={fileError} disabled={busy || !!capMessage} />}

          {phase.kind === "analyzing" && (
            <div className="flex min-h-[22rem] flex-col items-center justify-center gap-5 rounded-3xl border border-border/80 bg-card/80 p-6 shadow-2xs backdrop-blur-xs">
              <div className="relative size-56 overflow-hidden rounded-3xl border border-border/70 bg-muted/50 shadow-lg">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={phase.previewUrl} alt="The photo you uploaded" className="size-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-primary/10 to-transparent" aria-hidden="true" />
                {/* the scanning beam */}
                <span aria-hidden="true" className="agro-scan-beam pointer-events-none absolute inset-x-0 h-14 bg-gradient-to-b from-transparent via-emerald-300/50 to-transparent motion-reduce:hidden" />
                <span aria-hidden="true" className="absolute inset-3 rounded-2xl ring-1 ring-white/50" />
              </div>
              <div className="text-center">
                <p className="text-lg font-bold tracking-tight text-foreground">Analyzing your photo...</p>
                <ul className="mx-auto mt-3 flex max-w-xs flex-col gap-2 text-left text-sm">
                  {ANALYZING_STAGES.map((label, i) => (
                    <li key={label} className={`flex items-center gap-2.5 transition-opacity duration-300 ${i > stage ? "opacity-40" : "opacity-100"}`}>
                      <span className={`flex size-5 shrink-0 items-center justify-center rounded-full ${i < stage ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary-ink"}`}>
                        {i < stage ? <Check className="size-3" aria-hidden="true" /> : i === stage ? <Loader2 className="size-3 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                      </span>
                      <span className={i === stage ? "font-semibold text-foreground" : "text-muted-foreground"}>{label}</span>
                    </li>
                  ))}
                </ul>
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
