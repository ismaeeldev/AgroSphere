"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Star, Sparkles } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { TOAST_DURATION, rateLimitMessage } from "@/lib/toasts";
import { cn } from "@/lib/utils";

const RATING_LABELS: Record<number, string> = {
  1: "1 star — Poor",
  2: "2 stars — Fair",
  3: "3 stars — Good",
  4: "4 stars — Very Good",
  5: "5 stars — Excellent",
};

// SRS 3.3.3a - verified-purchaser review form (rendered only when the server found an eligible delivered order).
export function ReviewForm({ productId }: { productId: string }) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const activeRating = hoverRating || rating;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (rating < 1) return setError("Please select a star rating.");
    if (body.trim().length < 10) {
      setError("Please write at least 10 characters.");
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
        // A store can hold new reviews until it approves them: say so, instead of claiming the review is already public.
        toast.success(data?.held === true ? "Thank you! Your review was received and will appear once the store approves it." : "Thank you! Your verified review is now live.", { duration: TOAST_DURATION.success });
        setRating(0);
        setHoverRating(0);
        setBody("");
        router.refresh();
        return;
      }
      const msg =
        res.status === 429
          ? rateLimitMessage(data, "Too many attempts. Please try again later.", res.headers.get("Retry-After"))
          : typeof data?.message === "string"
            ? data.message
            : "Could not post your review. Please try again.";
      setError(msg);
      toast.error(msg, { duration: TOAST_DURATION.error });
      if (res.status === 409) router.refresh();
    } catch {
      const msg = "Could not post your review. Check your internet connection and try again.";
      setError(msg);
      toast.error(msg, { duration: TOAST_DURATION.error });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-8 max-w-2xl space-y-5 rounded-2xl border border-border/80 bg-card p-6 shadow-xs sm:p-7"
      aria-label="Write a verified review"
      noValidate
    >
      <div className="flex items-center gap-2 border-b border-border/50 pb-4">
        <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary dark:bg-primary/20">
          <Sparkles className="size-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-foreground">Write a verified review</h3>
          <p className="text-xs text-muted-foreground">Share your hands-on experience with other agricultural producers.</p>
        </div>
      </div>

      <fieldset className="space-y-2">
        <div className="flex items-center justify-between">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Rating <span className="text-destructive">*</span>
          </legend>
          <span className="text-xs font-medium text-muted-foreground h-4">
            {activeRating > 0 ? RATING_LABELS[activeRating] : "Select your rating"}
          </span>
        </div>
        <div className="flex gap-1.5" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              // Radio-group keyboard behaviour: one tab stop, arrow keys move and select (roving tabindex).
              tabIndex={rating === n || (rating === 0 && n === 1) ? 0 : -1}
              onKeyDown={(e) => {
                const next = e.key === "ArrowRight" || e.key === "ArrowUp" ? Math.min(5, (rating || 0) + 1) : e.key === "ArrowLeft" || e.key === "ArrowDown" ? Math.max(1, (rating || 2) - 1) : null;
                if (next === null) return;
                e.preventDefault();
                setRating(next);
                setError(null);
                (e.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
              }}
              onClick={() => { setRating(n); setError(null); }}
              onMouseEnter={() => setHoverRating(n)}
              onMouseLeave={() => setHoverRating(0)}
              className="flex size-11 items-center justify-center rounded-xl border border-border/60 bg-background/50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-all motion-reduce:transition-none active:scale-95"
            >
              <Star
                className={cn(
                  "size-6 transition-transform motion-reduce:transition-none",
                  n <= activeRating ? "fill-warning text-warning-ink scale-110" : "text-muted-foreground/30 hover:text-muted-foreground/60"
                )}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="review-body" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Your Review <span className="text-destructive">*</span>
          </Label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {body.length}/2000
          </span>
        </div>
        <Textarea
          id="review-body"
          ref={bodyRef}
          value={body}
          maxLength={2000}
          rows={4}
          onChange={(e) => { setBody(e.target.value); if (error && e.target.value.trim().length >= 10) setError(null); }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "review-error" : undefined}
          placeholder="How did this product perform? Describe application ease, crop yield response, or packaging quality…"
          className="text-sm resize-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        />
      </div>

      {error && (
        <p id="review-error" role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <div className="pt-1">
        <Button
          type="submit"
          className="min-h-11 px-6 active:scale-95 transition-all motion-reduce:transition-none font-medium"
          disabled={busy}
          aria-busy={busy}
        >
          {busy && <Loader2 className="size-4 mr-2 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {busy ? "Publishing review…" : "Submit review"}
        </Button>
      </div>
    </form>
  );
}
