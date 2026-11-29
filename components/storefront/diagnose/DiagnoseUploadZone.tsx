"use client";

import { useRef, useState } from "react";
import { Camera, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";

// Module 11.3 - adapted from the chatbot's ScanMode upload-zone markup (dashed dropzone, drag-and-drop, "OR"
// divider, Capture Photo control). New here: real states (idle / drag-over / error), semantic tokens only, 44px
// targets, and a `capture="environment"` input that degrades to a normal file picker on desktops that ignore it.
const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const ACCEPT = "image/jpeg,image/png,image/webp";

export function DiagnoseUploadZone({ onFile, error, disabled }: { onFile: (file: File) => void; error: string | null; disabled?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function pick(files: FileList | null) {
    const f = files?.[0];
    if (f) onFile(f);
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!disabled) pick(e.dataTransfer.files);
        }}
        className={cn(
          "flex min-h-[22rem] flex-col items-center justify-center gap-5 rounded-3xl border-2 border-dashed bg-card/80 px-6 py-10 text-center shadow-2xs backdrop-blur-xs transition-all duration-200 motion-reduce:transition-none",
          dragging ? "border-primary bg-primary/5 scale-[1.01]" : error ? "border-destructive/60 bg-destructive/5" : "border-border/80 hover:border-primary/50 hover:bg-card hover:shadow-xs",
          disabled && "pointer-events-none opacity-60",
        )}
      >
        <div className="flex size-20 items-center justify-center rounded-3xl border border-primary/20 bg-primary/10 text-primary-ink shadow-sm ring-4 ring-primary/5 transition-transform duration-300 hover:scale-105 motion-reduce:transition-none" aria-hidden="true">
          <UploadCloud className="size-8" />
        </div>
        <div>
          <p className="text-lg font-semibold tracking-tight text-foreground">{dragging ? "Drop the photo to scan it" : "Drag and drop a photo here"}</p>
          <p className="mt-1 text-xs text-muted-foreground">JPEG, PNG or WEBP, phone photos are shrunk for you. One clear, close-up photo of the affected leaf or plant.</p>
        </div>

        <div className="flex w-full max-w-xs items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground" aria-hidden="true">
          <div className="h-px flex-1 bg-border" />
          <span>or</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <div className="flex w-full max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={disabled}
            className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-7 text-sm font-semibold text-primary-foreground shadow-xs transition-all duration-150 hover:bg-primary/90 hover:shadow-sm active:scale-[0.98] motion-reduce:transition-none", FOCUS_RING)}
          >
            <UploadCloud className="size-4" aria-hidden="true" /> Choose a photo
          </button>
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            disabled={disabled}
            className={cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border/80 bg-background/80 px-7 text-sm font-semibold text-foreground shadow-2xs backdrop-blur-xs transition-all duration-150 hover:border-primary/50 hover:bg-background hover:text-primary-ink hover:shadow-xs active:scale-[0.98] motion-reduce:transition-none", FOCUS_RING)}
          >
            <Camera className="size-4" aria-hidden="true" /> Take a photo
          </button>
        </div>
        <input ref={fileRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a crop photo" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        {/* capture="environment" opens the rear camera on phones; desktops ignore it and show the normal picker. */}
        <input ref={cameraRef} type="file" accept={ACCEPT} capture="environment" className="sr-only" tabIndex={-1} aria-label="Take a crop photo with your camera" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      </div>
      {/* Reserved line: an error appearing never shifts the page. */}
      <p role="alert" aria-live="assertive" className="mt-2 min-h-5 text-sm text-destructive">{error}</p>
    </div>
  );
}
