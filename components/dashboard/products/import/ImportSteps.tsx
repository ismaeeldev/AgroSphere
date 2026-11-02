"use client";

import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { COLUMN_LABELS, REQUIRED_COLUMNS, TEMPLATE_COLUMNS, type TemplateColumn } from "@/lib/product-import/constants";
import type { ColumnMapping } from "@/lib/product-import/mapping";
import type { ImportJobDTO } from "@/lib/product-import/db";

// Module 12.1 - presentational steps of the import wizard. Pure props in, markup out (so every state can
// be server-rendered in tests). Tokens only; every interactive target is >= 44px on touch.

const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function StepUpload({
  busy,
  error,
  maxMb,
  maxRows,
  onFile,
}: {
  busy: boolean;
  error: string | null;
  maxMb: number;
  maxRows: number;
  onFile: (f: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <section aria-labelledby="import-upload-h" className="space-y-4">
      <h2 id="import-upload-h" className="text-lg font-semibold">
        Upload your CSV file
      </h2>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f && !busy) onFile(f);
        }}
        className={cn(
          "flex min-h-44 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-card/40 px-4 py-10 text-center transition-colors motion-reduce:transition-none",
          over ? "border-primary bg-primary/5" : "border-border",
        )}
      >
        {busy ? <Loader2 className="size-8 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" /> : <UploadCloud className="size-8 text-muted-foreground" aria-hidden="true" />}
        <p className="text-sm text-muted-foreground">{busy ? "Reading your file…" : "Drag and drop a .csv file here, or"}</p>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          tabIndex={-1}
          aria-label="CSV file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = "";
          }}
        />
        <Button type="button" className={cn("min-h-11", FOCUS)} disabled={busy} onClick={() => input.current?.click()}>
          Choose CSV file
        </Button>
        <p className="text-xs text-muted-foreground">
          Up to {maxMb} MB and {maxRows.toLocaleString("en-US")} products per file.
        </p>
      </div>
      <div aria-live="polite">
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Not sure about the format?{" "}
        <a href="/api/dashboard/products/import/template" download className={cn("inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4", FOCUS)}>
          Download template
        </a>{" "}
        (one example row included). Existing SKUs are always rejected: bulk import only adds new products.
      </p>
    </section>
  );
}

const NONE = "-1";

export function StepPreview({
  headers,
  preview,
  mapping,
  missing,
  starting,
  error,
  totalRows,
  fileName,
  onMapping,
  onStart,
  onDiscard,
}: {
  headers: string[];
  preview: string[][];
  mapping: ColumnMapping;
  missing: TemplateColumn[];
  starting: boolean;
  error: string | null;
  totalRows: number;
  fileName: string;
  onMapping: (col: TemplateColumn, index: number | null) => void;
  onStart: () => void;
  onDiscard: () => void;
}) {
  const items = [{ value: NONE, label: "Not mapped" }, ...headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))];
  return (
    <section aria-labelledby="import-preview-h" className="space-y-6">
      <div className="space-y-1">
        <h2 id="import-preview-h" className="text-lg font-semibold">
          Check your columns
        </h2>
        <p className="text-sm text-muted-foreground">
          <FileSpreadsheet className="mr-1 inline size-4 align-text-bottom" aria-hidden="true" />
          {fileName}: {totalRows.toLocaleString("en-US")} product row{totalRows === 1 ? "" : "s"}. Columns we do not recognise are ignored.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border" tabIndex={0} role="region" aria-label="Preview of the first 10 rows">
        <table className="w-full min-w-max text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium text-muted-foreground">#</th>
              {headers.map((h, i) => (
                <th key={i} scope="col" className="px-3 py-2 font-medium">
                  {h || `Column ${i + 1}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.map((row, r) => (
              <tr key={r} className="border-t">
                <td className="px-3 py-2 text-muted-foreground">{r + 1}</td>
                {headers.map((_, c) => (
                  <td key={c} className="max-w-64 truncate px-3 py-2" title={row[c] ?? ""}>
                    {row[c] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Match your columns to product fields</legend>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {TEMPLATE_COLUMNS.map((col) => {
            const required = (REQUIRED_COLUMNS as readonly string[]).includes(col);
            const value = mapping[col] === null ? NONE : String(mapping[col]);
            const id = `map-${col}`;
            return (
              <div key={col} className="space-y-1">
                <label htmlFor={id} className="text-sm font-medium">
                  {COLUMN_LABELS[col]}
                  {required && <span className="text-destructive"> *</span>}
                </label>
                <Select items={items} value={value} onValueChange={(v) => onMapping(col, v === NONE || v === null ? null : Number(v))}>
                  <SelectTrigger id={id} className={cn("min-h-11 w-full", FOCUS)} aria-invalid={missing.includes(col) || undefined}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((it) => (
                      <SelectItem key={it.value} value={it.value}>
                        {it.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })}
        </div>
      </fieldset>

      <div aria-live="polite" className="space-y-2">
        {missing.length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Choose a column for: {missing.map((m) => COLUMN_LABELS[m]).join(", ")}.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="outline" className={cn("min-h-11", FOCUS)} onClick={onDiscard} disabled={starting}>
          Choose a different file
        </Button>
        <Button type="button" className={cn("min-h-11", FOCUS)} onClick={onStart} disabled={missing.length > 0 || starting}>
          {starting ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          Import {totalRows.toLocaleString("en-US")} product{totalRows === 1 ? "" : "s"}
        </Button>
      </div>
    </section>
  );
}

export function ProcessingProgress({ job }: { job: Pick<ImportJobDTO, "processedCount" | "totalRows" | "status"> }) {
  const pct = job.totalRows === 0 ? 0 : Math.round((job.processedCount / job.totalRows) * 100);
  const current = Math.min(job.processedCount + 1, job.totalRows);
  const text = job.status === "queued" ? "Waiting to start…" : `Processing row ${current} of ${job.totalRows}…`;
  return (
    <section aria-labelledby="import-proc-h" className="space-y-4">
      <h2 id="import-proc-h" className="text-lg font-semibold">
        Importing your products
      </h2>
      <Progress value={pct} aria-label="Import progress" />
      <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {text}
      </p>
      <p className="text-sm text-muted-foreground">You can leave this page. The import keeps running and the results will be here when you come back.</p>
    </section>
  );
}

export function StatTiles({ imported, failed }: { imported: number; failed: number }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="rounded-xl border bg-card p-4">
        <p className="text-3xl font-bold">{imported.toLocaleString("en-US")}</p>
        <p className="text-sm text-muted-foreground">Imported</p>
      </div>
      <div className="rounded-xl border bg-card p-4">
        <p className={cn("text-3xl font-bold", failed > 0 && "text-destructive")}>{failed.toLocaleString("en-US")}</p>
        <p className="text-sm text-muted-foreground">Failed</p>
      </div>
    </div>
  );
}

export function ResultsSummary({ job, onAgain }: { job: ImportJobDTO; onAgain: () => void }) {
  return (
    <section aria-labelledby="import-res-h" className="space-y-4">
      <h2 id="import-res-h" className="flex items-center gap-2 text-lg font-semibold">
        <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
        Import finished
      </h2>
      <p role="status" className="text-sm text-muted-foreground">
        {job.importedCount} imported, {job.failedCount} failed.
      </p>
      <StatTiles imported={job.importedCount} failed={job.failedCount} />
      <div className="flex flex-col gap-2 sm:flex-row">
        {job.failedCount > 0 && (
          <Button render={<a href={`/api/dashboard/products/import/${job.id}/rejected`} download />} nativeButton={false} variant="outline" className={cn("min-h-11", FOCUS)}>
            <Download className="size-4" aria-hidden="true" />
            Download Rejected Rows
          </Button>
        )}
        <Button type="button" className={cn("min-h-11", FOCUS)} onClick={onAgain}>
          Import another file
        </Button>
      </div>
      {job.failedCount > 0 && (
        <p className="text-sm text-muted-foreground">The rejected-rows file has your original columns plus a failureReason column. Fix the rows and upload it again as it is.</p>
      )}
    </section>
  );
}

export function ProcessingError({ job, onAgain }: { job: ImportJobDTO; onAgain: () => void }) {
  return (
    <section aria-labelledby="import-err-h" className="space-y-4">
      <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="space-y-1">
          <h2 id="import-err-h" className="font-semibold text-destructive">
            Something went wrong processing your file
          </h2>
          <p className="text-sm text-muted-foreground">No products were affected beyond what is shown below. Products already imported are kept.</p>
        </div>
      </div>
      <StatTiles imported={job.importedCount} failed={job.failedCount} />
      <p className="text-sm text-muted-foreground">
        {job.processedCount} of {job.totalRows} rows were handled before the problem.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {job.failedCount > 0 && (
          <Button render={<a href={`/api/dashboard/products/import/${job.id}/rejected`} download />} nativeButton={false} variant="outline" className={cn("min-h-11", FOCUS)}>
            <Download className="size-4" aria-hidden="true" />
            Download Rejected Rows
          </Button>
        )}
        <Button type="button" className={cn("min-h-11", FOCUS)} onClick={onAgain}>
          Start a new import
        </Button>
      </div>
    </section>
  );
}
