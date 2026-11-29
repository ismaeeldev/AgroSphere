"use client";

/* eslint-disable @next/next/no-img-element */

import { useId, useRef, useState } from "react";
import { ImageOff, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/dashboard/forms/FormCards";
import { Label } from "@/components/ui/label";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { FOCUS_RING } from "./cms-client";

const MAX_BYTES = 5 * 1024 * 1024;

interface CmsImageSlotProps {
  label: string;
  value: string | null;
  onChange: (url: string | null) => void;
  /** Preview box shape. */
  shape?: "wide" | "square" | "og";
  hint?: string;
  error?: string;
  onBusyChange?: (busy: boolean) => void;
}

// Module 9.6 - the one image slot for logo / favicon / section image / OG image. Storage-quota rejection
// happens on the SERVER before Cloudinary (409 storage_quota_exceeded, message shown verbatim); a vendor
// or network failure shows the standard retry toast and the slot keeps its previous state. A stored URL
// whose file has since been deleted from Cloudinary renders a graceful "unavailable" tile (never a crash).
export function CmsImageSlot({ label, value, onChange, shape = "wide", hint, error, onBusyChange }: CmsImageSlotProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [broken, setBroken] = useState<string | null>(null);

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
      const res = await fetch("/api/dashboard/settings/upload-image", { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiErr = parseApiError(body);
        if (res.status >= 500 || apiErr.error === "internal_error") throw new Error("upload_failed");
        toast.error(apiErr.message);
        return;
      }
      if (typeof body?.url !== "string") throw new Error("upload_failed");
      onChange(body.url);
    } catch {
      toast.error("Upload failed — try again");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const box = shape === "wide" ? "aspect-[16/9] w-full max-w-sm rounded-xl" : shape === "og" ? "aspect-[1.91/1] w-full max-w-sm rounded-xl" : "size-20 rounded-xl";
  const isBroken = value !== null && broken === value;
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
      <div className={cn("relative overflow-hidden border border-border/80 bg-muted/25 shadow-2xs transition-colors duration-150 hover:border-border hover:bg-muted/40 motion-reduce:transition-none", box, !value && "border-dashed", error && "border-destructive")}>
        {value && !isBroken ? (
          <img src={value} alt={`${label} preview`} className="h-full w-full object-contain" onError={() => setBroken(value)} />
        ) : value && isBroken ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground" role="img" aria-label={`${label} is unavailable`}>
            <ImageOff className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs">Image unavailable</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            aria-label={`Upload ${label.toLowerCase()}`}
            className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
          >
            <ImagePlus className="h-5 w-5" aria-hidden="true" />
            <span className="text-xs font-medium">Upload</span>
          </button>
        )}
        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70 backdrop-blur-xs" role="status" aria-label={`Uploading ${label.toLowerCase()}`}>
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          </div>
        )}
      </div>
      {value && (
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" size="xs" disabled={uploading} onClick={() => inputRef.current?.click()} className={cn(FOCUS_RING, "rounded-lg border-border/80 text-xs font-medium shadow-2xs transition-colors duration-150 max-md:min-h-11 motion-reduce:transition-none")}>
            Replace
          </Button>
          <Button type="button" variant="ghost" size="xs" disabled={uploading} onClick={() => onChange(null)} aria-label={`Remove ${label.toLowerCase()}`} className={cn(FOCUS_RING, "rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-destructive/10 hover:text-destructive max-md:min-h-11 max-md:min-w-11 motion-reduce:transition-none")}>
            <Trash2 className="h-3 w-3" aria-hidden="true" />
          </Button>
        </div>
      )}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError id={`${inputId}-error`} message={error} />
    </div>
  );
}
