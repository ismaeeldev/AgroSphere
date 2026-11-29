"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** Copy-to-clipboard with three-way feedback: icon swap, polite live text and a toast. Failure is reported, never silent. */
export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
      toast.success("Copied to clipboard");
    } catch {
      setState("failed");
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium text-foreground outline-none transition-colors duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 sm:min-h-8",
        className,
      )}
    >
      {state === "copied" ? <Check className="size-3.5 text-success-ink" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      {state === "copied" ? "Copied" : label}
      <span role="status" aria-live="polite" className="sr-only">
        {state === "copied" ? "Copied to clipboard" : state === "failed" ? "Copy failed" : ""}
      </span>
    </button>
  );
}
