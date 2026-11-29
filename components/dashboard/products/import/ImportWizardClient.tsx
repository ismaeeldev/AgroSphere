"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { motion, useReducedMotion } from "framer-motion";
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
          const next = body.job as ImportJobDTO;
          apply(next);
          pollDelay.current = POLL_MS;
          if (next.status === "completed") toast.success("Import finished.");
          else if (next.status === "failed") toast.error("The import failed. See the details below.");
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
    const reject = (m: string) => {
      setError(m);
      toast.error(m);
    };
    if (busy) return;
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") return reject("Please choose a .csv file. In Excel use Save As, then CSV (Comma delimited).");
    if (file.size === 0) return reject("That file is empty. Download the template and fill it in.");
    if (file.size > IMPORT_LIMITS.maxFileBytes) return reject(`That file is too large. CSV files must be ${IMPORT_LIMITS.maxFileBytes / (1024 * 1024)} MB or smaller.`);
    setBusy(true);
    try {
      const res = await fetch(BASE, { method: "POST", headers: { "Content-Type": "text/csv", "x-file-name": encodeURIComponent(file.name) }, body: file });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(parseApiError(body).message);
      setData({ preview: body.preview, mapping: body.suggestedMapping });
      setJob(body.job);
      setPhase("preview");
      toast.success(`File read: ${Number(body.job.totalRows).toLocaleString("en-US")} ${body.job.totalRows === 1 ? "row" : "rows"} ready to preview.`);
    } catch (e) {
      const m = e instanceof Error ? e.message : "Upload failed. Please try again.";
      setError(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  const [updateExisting, setUpdateExisting] = useState(false);
  // F-2109: overwriting stock with the sheet is a separate, off-by-default choice.
  const [updateStock, setUpdateStock] = useState(false);
  // F-3622: preview of the stock changes an update-by-SKU import would make, shown before Start.
  type StockPreview = { changes: { rowNumber: number; sku: string; name: string; current: number; sheet: number; delta: number }[]; unchanged: number; totalMatched: number; truncated: boolean };
  const [stockRes, setStockRes] = useState<{ key: string; data: StockPreview | null } | null>(null);
  const stockKey = job && data ? job.id + JSON.stringify(data.mapping) : "";
  const wantPreview = confirmOpen && updateExisting && updateStock && stockKey !== "";
  useEffect(() => {
    if (!wantPreview || !job || !data) return;
    let cancelled = false;
    const key = stockKey;
    fetch(`${BASE}/${job.id}/stock-preview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mapping: data.mapping }) })
      .then(async (r) => { const b = await r.json().catch(() => null); if (!r.ok) throw new Error("preview_failed"); if (!cancelled) setStockRes({ key, data: b }); })
      .catch(() => { if (!cancelled) setStockRes({ key, data: null }); });
    return () => { cancelled = true; };
  }, [wantPreview, stockKey, job, data]);
  const stockPrev = stockRes && stockRes.key === stockKey ? stockRes.data : null;
  const stockPrevState: "idle" | "loading" | "error" = !wantPreview ? "idle" : stockRes && stockRes.key === stockKey ? (stockRes.data ? "idle" : "error") : "loading";

  async function start() {
    if (!job || !data || busy) return;
    setConfirmOpen(false);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${BASE}/${job.id}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mapping: data.mapping, updateExisting, updateStock: updateExisting && updateStock }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(parseApiError(body).message);
      pollDelay.current = POLL_MS;
      apply(body.job);
      toast.info("Import started. You can leave this page.");
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not start the import.";
      setError(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (!job) return;
    setDiscardOpen(false);
    try {
      const res = await fetch(`${BASE}/${job.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error("discard_failed"); // 404: already gone, so the preview is stale
    } catch {
      // Keep the preview so the job is not orphaned silently; the user can retry.
      toast.error("Couldn't discard the file. Try again.");
      return;
    }
    toast.success("File discarded.");
    reset();
  }

  function reset() {
    setJob(null);
    setData(null);
    setError(null);
    setPhase("upload");
  }

  const reduce = useReducedMotion();
  // After a step change (upload to preview, preview to progress, ...) move focus to the new step heading so keyboard and
  // screen-reader users land on the new content instead of on a button that no longer exists.
  const stepRegion = useRef<HTMLDivElement>(null);
  const prevPhase = useRef<Phase>("loading");
  useEffect(() => {
    const before = prevPhase.current;
    prevPhase.current = phase;
    if (before === "loading" || before === phase || phase === "loading") return;
    const h = stepRegion.current?.querySelector<HTMLElement>("h2");
    if (h) {
      h.tabIndex = -1;
      h.focus();
    }
  }, [phase]);
  const step = phase === "upload" || phase === "loading" ? 1 : phase === "preview" ? 2 : 3;
  const missing = data ? missingRequired(data.mapping) : [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-2">
        <WizardStepIndicator currentStep={step} labels={STEP_LABELS} />
        <p className="text-sm text-muted-foreground sm:hidden" aria-hidden="true">
          Step {step} of 3: {STEP_LABELS[step - 1]}
        </p>
      </div>

      <motion.div key={phase} ref={stepRegion} className="space-y-6" initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduce ? 0 : 0.6, ease: [0.22, 1, 0.36, 1] }}>
      {phase === "loading" && (
        <div className="space-y-4" role="status" aria-busy="true">
          <span className="sr-only">Loading import</span>
          <ShimmeringSkeleton className="h-6 w-56" />
          <ShimmeringSkeleton className="h-44 w-full rounded-lg" />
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
                <AlertDialogTitle>Start importing {job.totalRows.toLocaleString("en-US")} {job.totalRows === 1 ? "row" : "rows"}?</AlertDialogTitle>
                <AlertDialogDescription>Valid products are added right away. Rows with problems are skipped and listed in a report you can download.</AlertDialogDescription>
                <label className="mt-3 flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} className="mt-1" />
                  <span>Update existing products with the same SKU (name, description, category and price; images are kept). Off by default: rows with an existing SKU are rejected.</span>
                </label>
                {updateExisting && (
                  <label className="mt-2 flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={updateStock} onChange={(e) => setUpdateStock(e.target.checked)} className="mt-1" />
                    <span>Also overwrite the current stock with the sheet numbers. Off by default: the live stock is kept, because the sheet may be older than recent sales.</span>
                  </label>
                )}
                {updateExisting && updateStock && (
                  <div className="mt-3 text-sm" aria-live="polite">
                    {stockPrevState === "loading" && <p className="text-muted-foreground">Checking which stock numbers would change...</p>}
                    {stockPrevState === "error" && <p className="text-destructive">Could not load the stock preview. You can still start the import; every stock change is recorded in the stock history.</p>}
                    {stockPrev && stockPrevState === "idle" && (
                      stockPrev.changes.length === 0 ? (
                        <p className="text-muted-foreground">No stock numbers would change ({stockPrev.totalMatched} matching {stockPrev.totalMatched === 1 ? "product" : "products"}).</p>
                      ) : (
                        <div>
                          <p className="font-medium">{stockPrev.changes.length} stock {stockPrev.changes.length === 1 ? "number" : "numbers"} will be overwritten by the sheet value. Check these are not older than recent sales:</p>
                          <div className="mt-2 max-h-48 overflow-auto rounded border">
                            <ul className="divide-y text-xs">
                              {stockPrev.changes.map((c) => (
                                <li key={c.rowNumber} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 p-1.5">
                                  <span className="min-w-0 break-words"><span className="font-medium">{c.sku}</span> {c.name}</span>
                                  <span className="whitespace-nowrap">{c.current} to {c.sheet} ({c.delta > 0 ? "+" : ""}{c.delta})</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          {stockPrev.truncated && <p className="mt-1 text-xs text-muted-foreground">Showing the first 200 changes.</p>}
                        </div>
                      )
                    )}
                  </div>
                )}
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
                <AlertDialogAction variant="destructive" onClick={() => void discard()}>Discard file</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
      {phase === "processing" && job && <ProcessingProgress job={job} />}
      {phase === "done" && job && <ResultsSummary job={job} onAgain={reset} />}
      {phase === "crashed" && job && <ProcessingError job={job} onAgain={reset} />}
      </motion.div>
    </div>
  );
}
