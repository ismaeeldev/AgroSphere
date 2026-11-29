"use client";

import { useRef, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Module 12.2 (SRS 3.14.3) - the ONE invoice-download control, used by the Dashboard order detail
// page and the Storefront /profile InvoiceDownloadButton. Both post to a route that calls the same
// generateInvoicePdf. States: idle, generating (disabled + spinner), error (inline text-destructive
// message under the button), ready (fallback link, in case a pop-up blocker swallowed the open).
export const INVOICE_ERROR_TEXT = "Couldn't generate invoice — try again";

export interface InvoiceDownloadProps {
  endpoint: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
  fetchImpl?: typeof fetch;
  /** Override for how the signed URL is opened. */
  open?: (url: string) => void;
}

function defaultOpen(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function InvoiceDownload({ endpoint, label = "Download invoice", ariaLabel = "Download invoice", className, fetchImpl, open }: InvoiceDownloadProps) {
  const [state, setState] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [message, setMessage] = useState(INVOICE_ERROR_TEXT);
  const [url, setUrl] = useState<string | null>(null);
  const busy = useRef(false);

  async function run() {
    if (busy.current) return;
    busy.current = true;
    setState("loading");
    try {
      const res = await (fetchImpl ?? fetch)(endpoint, { method: "POST", signal: AbortSignal.timeout(45000) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.pdfUrl) {
        setMessage(typeof body?.message === "string" && res.status < 500 ? body.message : INVOICE_ERROR_TEXT);
        setState("error");
        return;
      }
      setUrl(body.pdfUrl);
      setState("ready");
      (open ?? defaultOpen)(body.pdfUrl);
    } catch {
      setMessage(INVOICE_ERROR_TEXT);
      setState("error");
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn(className ?? "min-h-11 md:min-h-0", "rounded-lg border-border/80 text-xs font-medium hover:bg-muted/40 transition-colors motion-reduce:transition-none shadow-2xs")}
        onClick={run}
        disabled={state === "loading"}
        aria-busy={state === "loading"}
        aria-label={ariaLabel}
      >
        {state === "loading" ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
        {state === "loading" ? "Preparing…" : label}
      </Button>
      <div aria-live="polite" className="text-sm">
        {state === "error" && (
          <p role="alert" className="text-xs text-destructive">
            {message}
          </p>
        )}
        {state === "ready" && url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md font-medium text-xs text-primary-ink underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
          >
            Open invoice
          </a>
        )}
      </div>
    </div>
  );
}
