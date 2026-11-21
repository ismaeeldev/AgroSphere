import { Star } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { ReviewForm } from "./ReviewForm";
import type { PublicReview } from "@/lib/reviews/storefront";

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={n <= Math.round(value) ? "size-4 fill-warning text-warning" : "size-4 text-muted-foreground"} aria-hidden="true" />
      ))}
    </span>
  );
}

// SRS 3.3.3a - public, verified-purchase review list (hidden reviews never reach this component).
export function ProductReviews({ productId, reviews, count, average, state }: { productId: string; reviews: PublicReview[]; count: number; average: number | null; state: "can_review" | "sign_in" | "none" }) {
  return (
    <section className="bg-background py-16" aria-labelledby="reviews-heading">
      <Container>
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 id="reviews-heading" className="text-3xl font-bold text-foreground">Customer reviews</h2>
          {average !== null && count > 0 && (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Stars value={average} /> {average.toFixed(1)} ({count} review{count === 1 ? "" : "s"})
            </span>
          )}
        </div>
        {/* Rating breakdown: only when every review is loaded, so the bars are exact. */}
        {average !== null && count > 0 && reviews.length === count && (
          <div className="mt-6 flex flex-col gap-6 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center">
            <div className="text-center sm:w-40">
              <p className="text-5xl font-extrabold tabular-nums text-foreground">{average.toFixed(1)}</p>
              <div className="mt-1 flex justify-center"><Stars value={average} /></div>
              <p className="mt-1 text-sm text-muted-foreground">{count} verified review{count === 1 ? "" : "s"}</p>
            </div>
            <ul className="flex-1 space-y-1.5" aria-label="Rating breakdown">
              {[5, 4, 3, 2, 1].map((n) => {
                const c = reviews.filter((r) => Math.round(r.rating) === n).length;
                return (
                  <li key={n} className="flex items-center gap-3 text-sm">
                    <span className="w-12 shrink-0 text-muted-foreground">{n} star{n === 1 ? "" : "s"}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                      <span className="block h-full rounded-full bg-warning" style={{ width: `${(c / count) * 100}%` }} />
                    </span>
                    <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{c}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {reviews.length === 0 ? (
          <div className="mt-6 flex items-center gap-4 rounded-2xl border border-dashed border-border bg-card p-6">
            <Star className="size-8 shrink-0 text-muted-foreground" aria-hidden="true" />
            <p className="text-muted-foreground">No reviews yet. Customers who received this product can be the first to share how it worked.</p>
          </div>
        ) : (
          <ul className="mt-6 space-y-4">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars value={r.rating} />
                  <span className="text-sm font-medium text-foreground">{r.author}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Verified purchase</span>
                  <time className="text-xs text-muted-foreground" dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}</time>
                </div>
                <p className="mt-2 whitespace-pre-line break-words text-foreground">{r.body}</p>
                {r.tenantResponse && (
                  <div className="mt-3 rounded-lg bg-muted p-3 text-sm">
                    <p className="font-medium text-foreground">Response from the seller</p>
                    <p className="mt-1 whitespace-pre-line break-words text-muted-foreground">{r.tenantResponse}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {state === "can_review" && <ReviewForm productId={productId} />}
        {state === "none" && <p className="mt-6 text-sm text-muted-foreground">Only customers who have received this product can review it.</p>}
        {state === "sign_in" && <p className="mt-6 text-sm text-muted-foreground">Sign in to review products you have received.</p>}
      </Container>
    </section>
  );
}
