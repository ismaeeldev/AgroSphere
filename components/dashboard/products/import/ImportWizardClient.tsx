"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { WizardStepIndicator } from "@/components/marketing/WizardStepIndicator";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { parseApiError } from "@/lib/api-error";
import { IMPORT_LIMITS } from "@/lib/product-import/constants";
import type { ImportJobDTO } from "@/lib/product-import/db";
import { emptyMapping, missingRequired, type ColumnMapping } from "@/lib/product-import/mapping";
import { ProcessingError, ProcessingProgress, ResultsSummary, StepPreview, StepUpload } from "./ImportSteps";

// Module 12.1 - 3-step wizard (Upload, Preview, Processing/Results). Progress is polled from the job
// status endpoint, and the job is rediscovered on mount, so leaving the page never loses a running import.

const STEP_LABELS = ["Upload", "Preview", "Processing"] as const;
const BASE = "/api/dashboard/products/import";
const POLL_MS = 2000;
const POLL_MAX_MS = 8000;

type Phase = "loading" | "upload" | "preview" | "processing" | "done" | "crashed";

interface PreviewData {
  preview: string[][];
  mapping: ColumnMapping;
}

export function ImportWizardClient() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [job, setJob] = useState<ImportJobDTO | null>(null);
  const [data, setData] = useState<PreviewData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const pollDelay = useRef(POLL_MS);

  const apply = useCallback((j: ImportJobDTO) => {
    setJob(j);
    setPhase(j.status === "completed" ? "done" : j.status === "failed" ? "crashed" : j.status === "uploaded" ? "preview" : "processing");
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(BASE);
        const body = await res.json().catch(() => null);
        if (!alive) return;
        if (!res.ok) throw new Error("load");
        const j = body?.job as ImportJobDTO | null;
        if (!j) return setPhase("upload");
        if (j.status === "uploaded") {
          const r = await fetch(`${BASE}/${j.id}`);
          const b = await r.json().catch(() => null);
          if (!alive) return;
          if (r.ok && b) {
            setData({ preview: b.preview, mapping: b.suggestedMapping });
            return apply(j);
          }
          return setPhase("upload");
        }
        apply(j);
      } catch {
        if (alive) {
          setError("We could not check for earlier imports. You can still upload a file.");
          setPhase("upload");
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [apply]);

  // Poll while a job is queued/processing. Backs off up to 8s; a network blip never ends the poll.
  const jobId = job?.id;
  const active = phase === "processing";
  useEffect(() => {
    if (!active || !jobId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`${BASE}/${jobId}`);
        const body = await res.json().catch(() => null);
        if (alive && res.ok && body?.job) {
          apply(body.job as ImportJobDTO);
          pollDelay.current = POLL_MS;
        }
      } catch {
        pollDelay.current = Math.min(pollDelay.current * 2, POLL_MAX_MS);
      }
      if (alive) timer = setTimeout(tick, pollDelay.current);
    };
    timer = setTimeout(tick, pollDelay.current);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [active, jobId, apply]);

  async function upload(file: File) {
    setError(null);
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") return setError("Please choose a .csv file. In Excel use Save As, then CSV (Comma delimited).");
    if (file.size > IMPORT_LIMITS.maxFileBytes) return setError(`That file is too large. CSV files must be ${IMPORT_LIMITS.maxFileBytes / (1024 * 1024)} MB or smaller.`);
    setBusy(true);
    try {
      const res = await fetch(BASE, { method: "POST", headers: { "Content-Type": "text/csv", "x-file-name": encodeURIComponent(file.name) }, body: file });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(parseApiError(body).message);
      setData({ preview: body.preview, mapping: body.suggestedMapping });
      setJob(body.job);
      setPhase("preview");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!job || !data) return;
    setConfirmOpen(false);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${BASE}/${job.id}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mapping: data.mapping }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(parseApiError(body).message);
      pollDelay.current = POLL_MS;
      apply(body.job);
      toast.info("Import started. You can leave this page.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the import.");
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (!job) return;
    setDiscardOpen(false);
    await fetch(`${BASE}/${job.id}`, { method: "DELETE" }).catch(() => undefined);
    reset();
  }

  function reset() {
    setJob(null);
    setData(null);
    setError(null);
    setPhase("upload");
  }

  const step = phase === "upload" || phase === "loading" ? 1 : phase === "preview" ? 2 : 3;
  const missing = data ? missingRequired(data.mapping) : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <WizardStepIndicator currentStep={step} labels={STEP_LABELS} />
        <p className="text-sm text-muted-foreground sm:hidden" aria-hidden="true">
          Step {step} of 3: {STEP_LABELS[step - 1]}
        </p>
      </div>

      {phase === "loading" && (
        <div className="space-y-4" aria-busy="true" aria-label="Loading import">
          <ShimmeringSkeleton className="h-6 w-56" />
          <ShimmeringSkeleton className="h-44 w-full rounded-xl" />
        </div>
      )}
      {phase === "upload" && (
        <StepUpload busy={busy} error={error} maxMb={IMPORT_LIMITS.maxFileBytes / (1024 * 1024)} maxRows={IMPORT_LIMITS.maxRows} onFile={(f) => void upload(f)} />
      )}
      {phase === "preview" && job && data && (
        <>
          <StepPreview
            headers={job.headers}
            preview={data.preview}
            mapping={data.mapping}
            missing={missing}
            starting={busy}
            error={error}
            totalRows={job.totalRows}
            fileName={job.fileName}
            onMapping={(col, idx) => setData({ ...data, mapping: { ...(data.mapping ?? emptyMapping()), [col]: idx } })}
            onStart={() => setConfirmOpen(true)}
            onDiscard={() => setDiscardOpen(true)}
          />
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Start importing {job.totalRows} rows?</AlertDialogTitle>
                <AlertDialogDescription>Valid products are added right away. Rows with problems are skipped and listed in a report you can download.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => void start()}>Start import</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Discard this file?</AlertDialogTitle>
                <AlertDialogDescription>Nothing has been imported yet. You can upload a different file.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep this file</AlertDialogCancel>
                <AlertDialogAction onClick={() => void discard()}>Discard</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
      {phase === "processing" && job && <ProcessingProgress job={job} />}
      {phase === "done" && job && <ResultsSummary job={job} onAgain={reset} />}
      {phase === "crashed" && job && <ProcessingError job={job} onAgain={reset} />}
    </div>
  );
}
