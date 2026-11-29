"use client";

import { useState, type ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

// Module 12.1 - CSV downloads (template, rejected rows, catalog export) through fetch instead of a bare
// <a download>: a plain link silently saves a JSON error body as "products-export.csv" on 403/429/5xx.
// Here: pending state (no double click), success toast, human error toast.

const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

function fileNameFrom(disposition: string | null, fallback: string): string {
  const m = disposition && /filename="?([^";]+)"?/i.exec(disposition);
  return m ? m[1] : fallback;
}

export async function downloadCsv(url: string, fallbackName: string, label: string): Promise<boolean> {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      const e = parseApiError(body);
      toast.error(e.error === "internal_error" ? `Couldn't download the ${label}. Try again.` : e.message);
      return false;
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = fileNameFrom(res.headers.get("content-disposition"), fallbackName);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    toast.success(`Your ${label} is downloading.`);
    return true;
  } catch {
    toast.error(`Couldn't download the ${label}. Check your connection and try again.`);
    return false;
  }
}

export function CsvDownloadButton({
  url,
  fallbackName,
  label,
  children,
  className,
  variant = "outline",
}: {
  url: string;
  fallbackName: string;
  label: string;
  children: ReactNode;
  className?: string;
  variant?: "outline" | "link";
}) {
  const [busy, setBusy] = useState(false);
  async function go() {
    if (busy) return;
    setBusy(true);
    try {
      await downloadCsv(url, fallbackName, label);
    } finally {
      setBusy(false);
    }
  }
  if (variant === "link") {
    return (
      <button
        type="button"
        onClick={() => void go()}
        disabled={busy}
        aria-busy={busy}
        className={cn("inline-flex min-h-11 items-center gap-1 font-medium text-foreground underline decoration-primary decoration-2 underline-offset-4 disabled:opacity-60", FOCUS, className)}
      >
        {busy && <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {children}
      </button>
    );
  }
  return (
    <Button type="button" variant="outline" onClick={() => void go()} disabled={busy} aria-busy={busy} className={cn("min-h-11", FOCUS, className)}>
      {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
      {children}
    </Button>
  );
}
