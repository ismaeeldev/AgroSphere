"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Loader2, RotateCw } from "lucide-react";

// A failed widget should offer a way forward, not just advice to refresh the browser: re-run the
// server render for this page in place.
export function RetryButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-md border bg-background px-3 text-xs font-medium text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
    >
      {pending ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCw className="size-3.5" aria-hidden="true" />}
      {pending ? "Retrying…" : "Try again"}
    </button>
  );
}
