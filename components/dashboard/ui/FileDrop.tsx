"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { AlertCircle, CheckCircle2, FileText, UploadCloud, X } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { describedBy, FieldError } from "@/components/dashboard/ui/Field";
import { formatBytes, validateFile } from "@/components/dashboard/ui/form-logic";

export interface FileEntry {
  id: string;
  name: string;
  size: number;
  /** 0-100 while uploading; undefined = not started. */
  progress?: number;
  status?: "uploading" | "done" | "error";
  error?: string;
}

/**
 * Drop zone. The real `<input type=file>` is the focusable control (Enter/Space open the picker, so the keyboard
 * path needs no extra code); drag-and-drop is an enhancement on the same label. Validation (type via `accept`, size
 * via `maxBytes`, count via `maxFiles`) runs before `onAdd`, and rejected files are listed in a role=alert region.
 * The parent owns upload state and feeds `files` (progress, status, error).
 */
export function FileDrop({ label = "Upload files", accept, maxBytes, maxFiles, multiple = true, files, onAdd, onRemove, disabled, error, hint, className, ...aria }: {
  label?: string; accept?: string; maxBytes?: number; maxFiles?: number; multiple?: boolean; files: readonly FileEntry[];
  onAdd: (accepted: File[]) => void; onRemove: (id: string) => void; disabled?: boolean; error?: string; hint?: string; className?: string;
  id?: string; "aria-describedby"?: string; "aria-invalid"?: true;
}) {
  const uid = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [drag, setDrag] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);

  const handle = (list: FileList | File[] | null) => {
    if (!list || disabled) return;
    const incoming = Array.from(list);
    const ok: File[] = [];
    const bad: string[] = [];
    let room = maxFiles === undefined ? Infinity : Math.max(0, maxFiles - files.length);
    for (const f of multiple ? incoming : incoming.slice(0, 1)) {
      const why = validateFile(f, { accept, maxBytes });
      if (why) bad.push(why);
      else if (room <= 0) bad.push(`${f.name} was not added: the limit is ${maxFiles} ${maxFiles === 1 ? "file" : "files"}.`);
      else { ok.push(f); room--; }
    }
    setRejected(bad);
    if (ok.length) onAdd(ok);
    if (inputRef.current) inputRef.current.value = "";
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); depth.current = 0; setDrag(false); handle(e.dataTransfer.files); };
  const rule = [accept && `Accepted: ${accept.replace(/,/g, ", ")}`, maxBytes !== undefined && `up to ${formatBytes(maxBytes)} each`, maxFiles !== undefined && `max ${maxFiles} ${maxFiles === 1 ? "file" : "files"}`].filter(Boolean).join(", ");
  const ruleId = `${uid}-rule`;
  const errId = `${uid}-err`;
  const invalid = !!error || rejected.length > 0 || aria["aria-invalid"] === true;

  return (
    <div className={cn("min-w-0 space-y-3", className)}>
      <label
        data-fk
        data-fk-drop=""
        data-drag={drag ? "" : undefined}
        data-invalid={invalid ? "" : undefined}
        onDragEnter={(e) => { e.preventDefault(); depth.current++; if (!disabled) setDrag(true); }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setDrag(false); }}
        onDrop={onDrop}
        className={cn(
          "flex min-h-36 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-input/80 bg-card/40 px-4 py-8 text-center shadow-2xs backdrop-blur-xs transition-all duration-150 hover:border-primary/50 hover:bg-muted/40 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-background data-[drag]:border-primary-ink data-[drag]:bg-primary/10 data-[drag]:scale-[1.005] data-[invalid]:border-destructive motion-reduce:transition-none",
          disabled && "pointer-events-none cursor-not-allowed opacity-60",
        )}
      >
        <div className={cn("flex size-12 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary-ink shadow-2xs transition-transform duration-150 motion-reduce:transition-none", drag && "-translate-y-0.5 scale-105")}>
          <UploadCloud className="size-6" aria-hidden="true" />
        </div>
        <span className="text-sm font-semibold tracking-tight text-foreground">{drag ? "Drop to add" : label}</span>
        <span className="text-xs text-muted-foreground">Drag files here or <span className="font-semibold text-primary-ink underline underline-offset-2">browse</span></span>
        {rule && <span id={ruleId} className="text-pretty font-mono text-xs text-muted-foreground/80">{rule}</span>}
        <input
          ref={inputRef}
          id={aria.id}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          aria-describedby={describedBy(aria["aria-describedby"], rule && ruleId, invalid && errId)}
          aria-invalid={invalid ? true : undefined}
          onChange={(e) => handle(e.target.files)}
          className="sr-only"
        />
      </label>
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      <div id={errId}>
        <FieldError>{error}</FieldError>
        {rejected.length > 0 && (
          <ul role="alert" className="space-y-1">
            {rejected.map((r) => <li key={r} className="flex items-start gap-1.5 text-xs text-destructive [overflow-wrap:anywhere]"><AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{r}</li>)}
          </ul>
        )}
      </div>
      {files.length > 0 && (
        <ul className="space-y-2" aria-label="Selected files">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-xl border border-border/80 bg-card/70 px-3.5 py-2.5 shadow-2xs backdrop-blur-xs">
              {f.status === "error" ? (
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive shadow-2xs">
                  <AlertCircle className="size-4" aria-hidden="true" />
                </div>
              ) : f.status === "done" ? (
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-success/30 bg-success/10 text-success shadow-2xs">
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                </div>
              ) : (
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary-ink shadow-2xs">
                  <FileText className="size-4" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold tracking-tight text-foreground" title={f.name}>{f.name}</p>
                <p className={cn("text-xs [overflow-wrap:anywhere]", f.status === "error" ? "text-destructive" : "text-muted-foreground")}>
                  {f.status === "error" ? (f.error ?? "Upload failed.") : f.status === "uploading" ? `Uploading, ${Math.round(f.progress ?? 0)}%` : f.status === "done" ? `${formatBytes(f.size)}, uploaded` : formatBytes(f.size)}
                </p>
                {f.status === "uploading" && <Progress value={f.progress ?? 0} aria-label={`Upload progress for ${f.name}`} className="mt-1.5 h-1.5 rounded-full" />}
              </div>
              <button
                type="button"
                onClick={() => onRemove(f.id)}
                aria-label={`${f.status === "uploading" ? "Cancel" : "Remove"} ${f.name}`}
                className="relative inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 text-muted-foreground shadow-2xs outline-none transition-all duration-150 hover:bg-muted/60 hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
