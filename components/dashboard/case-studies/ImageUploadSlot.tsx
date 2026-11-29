"use client";

/* eslint-disable @next/next/no-img-element */

import { useId, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { FieldError } from "@/components/dashboard/ui/Field";

const MAX_BYTES = 5 * 1024 * 1024;
const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

interface ImageUploadSlotProps {
  label: string;
  value: string | null;
  onChange: (url: string | null) => void;
  /** "wide" = before/after slot (4:3 preview); "avatar" = small round farmer photo. */
  variant?: "wide" | "avatar";
  error?: string;
  /** Reported so the parent can block Save/Publish while an upload is mid-flight. */
  onBusyChange?: (busy: boolean) => void;
}

// Module 9.2 — one image slot. The storage-quota rejection happens on the SERVER before the file
// is ever sent to Cloudinary (409 storage_quota_exceeded -> its message is shown as-is); a failed
// upload (network / Cloudinary, 502) shows "Upload failed — try again" and the slot returns to
// the state it had before the attempt, so a spinner can never get stuck.
export function ImageUploadSlot({ label, value, onChange, variant = "wide", error, onBusyChange }: ImageUploadSlotProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  const setBusy = (b: boolean) => {
    setUploading(b);
    onBusyChange?.(b);
  };

  async function onFile(file: File) {
    setLocalError(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setLocalError("Only PNG, JPEG, or WEBP images are allowed.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setLocalError("Image must be 5 MB or smaller.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/dashboard/case-studies/upload-image", { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiErr = parseApiError(body);
        // Quota (and other 4xx) rejections keep their specific copy; vendor/network failures get
        // the standard retry toast.
        if (res.status >= 500 || apiErr.error === "internal_error") throw new Error("upload_failed");
        setLocalError(apiErr.message);
        toast.error(apiErr.message);
        return;
      }
      if (typeof body?.url !== "string") throw new Error("upload_failed");
      onChange(body.url);
      setLocalError(null);
    } catch {
      // Network drop / Cloudinary error: standard retry copy; the slot keeps its previous state.
      setLocalError("Upload failed. Try again.");
      toast.error("Upload failed — try again");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const wide = variant === "wide";
  const shownError = localError ?? error;
  const errId = `${inputId}-err`;
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={inputId}>{label}</Label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        disabled={uploading}
        aria-invalid={shownError ? true : undefined}
        aria-describedby={shownError ? errId : undefined}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <div
        className={cn(
          "relative overflow-hidden border border-border/80 bg-muted/25 shadow-2xs transition-colors duration-150 hover:border-border hover:bg-muted/40 motion-reduce:transition-none",
          wide ? "aspect-[4/3] w-full rounded-xl" : "h-16 w-16 rounded-full",
          !value && "border-dashed",
          shownError && "border-destructive",
          drag && "border-ring bg-muted ring-2 ring-ring/40"
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files?.[0];
          if (f && !uploading) void onFile(f);
        }}
      >
        {value ? (
          <img src={value} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            aria-label={`Upload ${label.toLowerCase()}`}
            className={cn(
              "flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
              !wide && "rounded-full"
            )}
          >
            <ImagePlus className={wide ? "h-6 w-6" : "h-5 w-5"} aria-hidden="true" />
            {wide && <span className="text-xs font-medium">Upload or drop</span>}
          </button>
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-xs" role="status" aria-label={`Uploading ${label.toLowerCase()}`}>
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          </div>
        )}
      </div>
      {value && (
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" size="xs" disabled={uploading} onClick={() => inputRef.current?.click()} className={cn(FOCUS_RING, "rounded-lg border-border/80 text-xs font-medium shadow-2xs transition-colors duration-150 max-md:h-11 motion-reduce:transition-none")}>
            Replace
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={uploading}
            onClick={() => onChange(null)}
            aria-label={`Remove ${label.toLowerCase()}`}
            className={cn(FOCUS_RING, "rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-destructive/10 hover:text-destructive max-md:size-11 motion-reduce:transition-none")}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </Button>
        </div>
      )}
      <FieldError id={errId}>{shownError}</FieldError>
    </div>
  );
}
