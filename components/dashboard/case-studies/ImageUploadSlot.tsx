/* eslint-disable @next/next/no-img-element */
"use client";

import { useId, useRef, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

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

  const setBusy = (b: boolean) => {
    setUploading(b);
    onBusyChange?.(b);
  };

  async function onFile(file: File) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast.error("Only PNG, JPEG, or WEBP images are allowed.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("Image must be 5 MB or smaller.");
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
        toast.error(apiErr.message);
        return;
      }
      if (typeof body?.url !== "string") throw new Error("upload_failed");
      onChange(body.url);
    } catch {
      // Network drop / Cloudinary error: standard retry copy; the slot keeps its previous state.
      toast.error("Upload failed — try again");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const wide = variant === "wide";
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
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
        }}
      />
      <div
        className={cn(
          "relative overflow-hidden border bg-muted/40",
          wide ? "aspect-[4/3] w-full rounded-lg" : "h-16 w-16 rounded-full",
          error && "border-destructive"
        )}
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
              "flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              !wide && "rounded-full"
            )}
          >
            <ImagePlus className={wide ? "h-6 w-6" : "h-5 w-5"} aria-hidden="true" />
            {wide && <span className="text-xs">Upload</span>}
          </button>
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70" role="status" aria-label={`Uploading ${label.toLowerCase()}`}>
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          </div>
        )}
      </div>
      {value && (
        <div className="flex gap-1">
          <Button type="button" variant="outline" size="xs" disabled={uploading} onClick={() => inputRef.current?.click()} className={FOCUS_RING}>
            Replace
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={uploading}
            onClick={() => onChange(null)}
            aria-label={`Remove ${label.toLowerCase()}`}
            className={FOCUS_RING}
          >
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </Button>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
