"use client";

import { Table } from "@/components/ui/table";
import { TABLE_ROW } from "@/components/shared/table-styles";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2 } from "lucide-react";
import { FileDrop } from "@/components/dashboard/ui/FileDrop";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { COLUMN_LABELS, REQUIRED_COLUMNS, TEMPLATE_COLUMNS, type TemplateColumn } from "@/lib/product-import/constants";
import type { ColumnMapping } from "@/lib/product-import/mapping";
import type { ImportJobDTO } from "@/lib/product-import/db";
import { CsvDownloadButton } from "./CsvDownload";
import { formatCount } from "../catalog-ui";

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
  return (
    <section aria-labelledby="import-upload-h" className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs sm:p-6">
      <h2 id="import-upload-h" className="font-heading text-base font-semibold tracking-tight">
        Upload your CSV file
      </h2>
      {/* Kit FileDrop: the real file input is the focus target (Enter/Space opens the picker); size and type are checked before onFile. */}
      <FileDrop
        label={busy ? "Reading your file…" : "Choose a CSV file"}
        accept=".csv,text/csv"
        maxBytes={maxMb * 1024 * 1024}
        multiple={false}
        files={[]}
        disabled={busy}
        hint={`Up to ${maxMb} MB and ${maxRows.toLocaleString("en-US")} products per file.`}
        onAdd={(accepted) => { if (accepted[0]) onFile(accepted[0]); }}
        onRemove={() => undefined}
      />
      <div aria-live="polite">
        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
      </div>
      <p className="border-t border-border/60 pt-4 text-sm leading-6 text-muted-foreground [&_a]:min-h-0 [&_button]:inline-flex [&_button]:min-h-0 [&_button]:align-baseline">
        Not sure about the format?{" "}
        <CsvDownloadButton variant="link" url="/api/dashboard/products/import/template" fallbackName="products-template.csv" label="template">
          Download template
        </CsvDownloadButton>{" "}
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

      <div className={cn("overflow-x-auto rounded-xl border bg-card shadow-xs", FOCUS)} tabIndex={0} role="region" aria-label="Preview of the first 10 rows">
        <Table className="w-full min-w-max text-sm">
          <thead className="bg-muted/60 text-left text-xs font-semibold tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">#</th>
              {headers.map((h, i) => (
                <th key={i} scope="col" className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {h || `Column ${i + 1}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.map((row, r) => (
              <tr key={r} className={TABLE_ROW}>
                <td className="px-3 py-2 font-mono tabular-nums text-muted-foreground">{r + 1}</td>
                {headers.map((_, c) => (
                  <td key={c} className="max-w-64 truncate px-3 py-2" title={row[c] ?? ""}>
                    {row[c] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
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
                  {required && (
                    <>
                      <span aria-hidden="true" className="text-destructive"> *</span>
                      <span className="sr-only"> (required)</span>
                    </>
                  )}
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
  const text = job.status === "queued" ? "Waiting to start…" : `Processing row ${formatCount(current)} of ${formatCount(job.totalRows)}…`;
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
      <div className="rounded-lg border bg-card p-4">
        <p className="text-3xl font-bold tabular-nums">{imported.toLocaleString("en-US")}</p>
        <p className="text-sm text-muted-foreground">Imported</p>
      </div>
      <div className="rounded-lg border bg-card p-4">
        <p className={cn("text-3xl font-bold tabular-nums", failed > 0 && "text-destructive")}>{failed.toLocaleString("en-US")}</p>
        <p className="text-sm text-muted-foreground">Failed</p>
      </div>
    </div>
  );
}

export function ResultsSummary({ job, onAgain }: { job: ImportJobDTO; onAgain: () => void }) {
  return (
    <section aria-labelledby="import-res-h" className="space-y-4">
      <h2 id="import-res-h" className="flex items-center gap-2 text-lg font-semibold">
        <CheckCircle2 className="size-5 text-success-ink" aria-hidden="true" />
        Import finished
      </h2>
      <p role="status" className="text-sm text-muted-foreground">
        {formatCount(job.importedCount)} imported, {formatCount(job.failedCount)} failed.
      </p>
      <StatTiles imported={job.importedCount} failed={job.failedCount} />
      <div className="flex flex-col gap-2 sm:flex-row">
        {job.failedCount > 0 && (
          <CsvDownloadButton url={`/api/dashboard/products/import/${job.id}/rejected`} fallbackName="rejected-rows.csv" label="rejected rows file">
            Download Rejected Rows
          </CsvDownloadButton>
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
      <div role="alert" className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div className="space-y-1">
          <h2 id="import-err-h" className="font-semibold text-destructive">
            Something went wrong processing your file
          </h2>
          <p className="text-sm text-muted-foreground">No products were affected beyond what&apos;s shown below: products that were already imported are kept, and nothing else was changed.</p>
        </div>
      </div>
      <StatTiles imported={job.importedCount} failed={job.failedCount} />
      <p className="text-sm text-muted-foreground">
        {formatCount(job.processedCount)} of {formatCount(job.totalRows)} rows were handled before the problem.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {job.failedCount > 0 && (
          <CsvDownloadButton url={`/api/dashboard/products/import/${job.id}/rejected`} fallbackName="rejected-rows.csv" label="rejected rows file">
            Download Rejected Rows
          </CsvDownloadButton>
        )}
        <Button type="button" className={cn("min-h-11", FOCUS)} onClick={onAgain}>
          Start a new import
        </Button>
      </div>
    </section>
  );
}
