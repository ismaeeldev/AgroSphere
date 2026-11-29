import Link from "next/link";
import { Star, ShieldCheck, CornerDownRight, MessageSquareHeart } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { ReviewForm } from "./ReviewForm";
import type { PublicReview } from "@/lib/reviews/storefront";
import { cn } from "@/lib/utils";

// Stars show the exact value: a 4.5 average fills four and a half stars (a grey row with a gold row clipped to value/5 on top), not five.
function Stars({ value, size = "md" }: { value: number; size?: "sm" | "md" | "lg" }) {
  const iconSize = size === "sm" ? "size-3.5" : size === "lg" ? "size-5" : "size-4";
  const row = (filled: boolean) => (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cn("shrink-0", iconSize, filled ? "fill-warning text-warning-ink" : "text-muted-foreground/30")} aria-hidden="true" />
      ))}
    </span>
  );
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className="relative inline-flex" role="img" aria-label={`${Number.isInteger(value) ? value : value.toFixed(1)} out of 5 stars`}>
      {row(false)}
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${pct}%` }}>
        {row(true)}
      </span>
    </span>
  );
}

// SRS 3.3.3a - public, verified-purchase review list (hidden reviews never reach this component).
export function ProductReviews({
  productId,
  reviews,
  count,
  average,
  state,
  signInHref = "/login",
}: {
  /** Where "Sign in" leads: the login page with a return address back to this product's reviews. */
  signInHref?: string;
  productId: string;
  reviews: PublicReview[];
  count: number;
  average: number | null;
  state: "can_review" | "sign_in" | "none";
}) {
  return (
    <section className="bg-background py-16 sm:py-20" aria-labelledby="reviews-heading">
      <Container>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 id="reviews-heading" className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Customer Reviews
            </h2>
            {average !== null && count > 0 && (
              <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Stars value={average} />
                <span className="tabular-nums font-semibold text-foreground">{average.toFixed(1)}</span>
                <span>({count} verified {count === 1 ? "review" : "reviews"})</span>
              </span>
            )}
          </div>
        </div>

        {/* Rating breakdown: only when every review is loaded, so the bars are exact. */}
        {average !== null && count > 0 && reviews.length === count && (
          <div className="mt-8 flex flex-col gap-8 rounded-2xl border border-border/80 bg-card p-6 shadow-xs sm:flex-row sm:items-center sm:p-8">
            <div className="flex flex-col items-center justify-center text-center sm:w-48 sm:border-r sm:border-border/60 sm:pr-8">
              <p className="text-5xl font-black tracking-tight tabular-nums text-foreground">{average.toFixed(1)}</p>
              <div className="mt-2 flex justify-center">
                <Stars value={average} size="lg" />
              </div>
              <p className="mt-2 text-xs font-medium text-muted-foreground">
                Based on {count} {count === 1 ? "rating" : "ratings"}
              </p>
            </div>
            <ul className="flex-1 space-y-2.5" aria-label="Rating breakdown">
              {[5, 4, 3, 2, 1].map((n) => {
                const c = reviews.filter((r) => Math.round(r.rating) === n).length;
                const percentage = count > 0 ? (c / count) * 100 : 0;
                return (
                  <li key={n} className="flex items-center gap-3 text-sm">
                    <span className="w-14 shrink-0 font-medium text-muted-foreground text-xs">
                      {n} {n === 1 ? "star" : "stars"}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted/60" aria-hidden="true">
                      <div
                        className="h-full rounded-full bg-warning transition-all duration-300 motion-reduce:transition-none"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                    <span className="w-8 shrink-0 text-right text-xs font-semibold tabular-nums text-muted-foreground">
                      {c}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {reviews.length === 0 ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/60 px-6 py-12 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-muted/70 text-muted-foreground mb-3">
              <MessageSquareHeart className="size-6" aria-hidden="true" />
            </div>
            <h3 className="text-base font-semibold text-foreground">No customer reviews yet</h3>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground leading-relaxed">
              Customers who have purchased and received this product will be the first to share their verified experience.
            </p>
          </div>
        ) : (
          <ul className="mt-8 space-y-4">
            {reviews.map((r) => {
              const authorInitials = r.author ? r.author.slice(0, 2).toUpperCase() : "CU";
              return (
                <li
                  key={r.id}
                  className="rounded-2xl border border-border/70 bg-card p-6 shadow-xs transition-colors motion-reduce:transition-none hover:border-border"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary dark:bg-primary/20">
                        {authorInitials}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{r.author}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success-ink dark:bg-success/20">
                          <ShieldCheck className="size-3" aria-hidden="true" />
                          Verified purchase
                        </span>
                      </div>
                    </div>
                    <time className="text-xs tabular-nums text-muted-foreground" dateTime={r.createdAt}>
                      {new Date(r.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })}
                    </time>
                  </div>

                  <div className="mt-2.5">
                    <Stars value={r.rating} />
                  </div>

                  <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">
                    {r.body}
                  </p>

                  {r.tenantResponse && (
                    <div className="mt-4 rounded-xl border-l-2 border-primary bg-muted/40 p-4 text-sm">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-primary mb-1">
                        <CornerDownRight className="size-3.5" aria-hidden="true" />
                        <span>Response from seller</span>
                      </div>
                      <p className="whitespace-pre-line break-words text-muted-foreground leading-relaxed">
                        {r.tenantResponse}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {reviews.length > 0 && count > reviews.length && (
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Showing the latest {reviews.length} of {count} reviews.
          </p>
        )}

        {state === "can_review" && <ReviewForm productId={productId} />}
        {state === "none" && (
          <p className="mt-8 text-center text-sm text-muted-foreground">
            Only customers with verified delivered purchases can review this product.
          </p>
        )}
        {state === "sign_in" && (
          <p className="mt-8 text-center text-sm text-muted-foreground">
            <Link href={signInHref} className="font-semibold text-primary-ink underline underline-offset-4 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring">
              Sign in
            </Link>{" "}
            to your account to review products you have purchased.
          </p>
        )}
      </Container>
    </section>
  );
}
