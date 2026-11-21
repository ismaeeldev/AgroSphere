"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { TOAST_DURATION, rateLimitMessage } from "@/lib/toasts";

// SRS 3.3.3a - verified-purchaser review form (rendered only when the server found an eligible delivered order).
export function ReviewForm({ productId }: { productId: string }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (rating < 1) return setError("Choose a star rating.");
    if (body.trim().length < 10) {
      setError("Write at least 10 characters.");
      bodyRef.current?.focus();
      return;
    }
    setError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      const res = await fetch(`/api/storefront/products/${encodeURIComponent(productId)}/reviews`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating, body }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success("Thanks - your review is live.", { duration: TOAST_DURATION.success });
        setRating(0);
        setBody("");
        router.refresh();
        return;
      }
      const msg = res.status === 429 ? rateLimitMessage(data, "Too many attempts. Try again later.", res.headers.get("Retry-After")) : typeof data?.message === "string" ? data.message : "Couldn't post your review. Try again.";
      setError(msg);
      toast.error(msg, { duration: TOAST_DURATION.error });
      if (res.status === 409) router.refresh();
    } catch {
      const msg = "Couldn't post your review. Check your connection and try again.";
      setError(msg);
      toast.error(msg, { duration: TOAST_DURATION.error });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 max-w-xl space-y-4 rounded-2xl border border-border bg-card p-5" aria-label="Write a review" noValidate>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-foreground">Your rating</legend>
        <div className="flex gap-1" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              onClick={() => setRating(n)}
              className="flex size-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Star className={n <= rating ? "size-6 fill-warning text-warning" : "size-6 text-muted-foreground"} aria-hidden="true" />
            </button>
          ))}
        </div>
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor="review-body">Your review</Label>
        <Textarea id="review-body" ref={bodyRef} value={body} maxLength={2000} rows={4} onChange={(e) => setBody(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? "review-error" : undefined} placeholder="How did it work for your crop?" />
      </div>
      {error && <p id="review-error" role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="min-h-11" disabled={busy} aria-busy={busy}>
        {busy && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {busy ? "Posting..." : "Post review"}
      </Button>
    </form>
  );
}
