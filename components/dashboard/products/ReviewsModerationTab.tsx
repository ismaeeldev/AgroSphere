"use client";

import { useEffect, useState } from "react";
import { HideReviewDialog } from "@/components/dashboard/reviews/HideReviewDialog";
import { toast } from "@/lib/toast";
import { Star, Loader2, EyeOff, Eye, Trash2, CornerDownRight, MessageSquareOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill, formatDate } from "./catalog-ui";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";
import { cn } from "@/lib/utils";

interface ReviewRow {
  id: string;
  rating: number;
  body: string;
  tenantResponse: string | null;
  createdAt: string;
  hiddenAt: string | null;
  customerName: string;
  verifiedPurchase: boolean;
  flagged: boolean;
}

interface ReviewsModerationTabProps {
  productId: string;
  /** Tenant IANA timezone for review dates (UTC when omitted). */
  timezone?: string;
}

// Reviews render in pages so a product with hundreds of reviews does not mount them all at once.
const PAGE_SIZE = 20;

const FOCUS = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Module 6.4 — Reviews moderation tab on the product edit page. Rating stars, reviewer name,
// body, submitted date, verified-purchase badge, Flagged badge, Hide/Restore/Delete actions, and an inline
// Respond field posting ProductReview.tenantResponse.
export function ReviewsModerationTab({ productId, timezone }: ReviewsModerationTabProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [respondDrafts, setRespondDrafts] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<ReviewRow | null>(null);
  const [hideTarget, setHideTarget] = useState<ReviewRow | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews`);
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error("load_failed");
      setReviews(body.reviews ?? []);
      setLoadError(false);
    } catch {
      setLoadError(true);
      toast.error("Could not load reviews.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  async function handleToggleHide(review: ReviewRow, hide?: { reason: string; note: string }) {
    if (busyId) return;
    if (!review.hiddenAt && !hide) { setHideTarget(review); return; }
    setHideTarget(null);
    setBusyId(review.id);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews/${review.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(review.hiddenAt ? { action: "restore" } : { action: "hide", reason: hide?.reason, note: hide?.note }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(review.hiddenAt ? "Review restored." : "Review hidden.");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not update review."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(review: ReviewRow) {
    if (busyId) return;
    setDeleteTarget(null);
    setBusyId(review.id);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews/${review.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Review deleted.");
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not delete review."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRespond(review: ReviewRow) {
    const responseText = respondDrafts[review.id]?.trim();
    if (!responseText || busyId) return;
    setBusyId(review.id);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews/${review.id}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response: responseText }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Response posted.");
      setRespondDrafts((d) => {
        const next = { ...d };
        delete next[review.id];
        return next;
      });
      void load();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not post response."));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div role="status" aria-busy="true" className="flex min-w-0 flex-col gap-4">
        <span className="sr-only">Loading reviews</span>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-44 motion-reduce:animate-none" />
              <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
            </div>
            <Skeleton className="h-4 w-28 motion-reduce:animate-none" />
            <Skeleton className="h-14 w-full motion-reduce:animate-none" />
            <div className="flex gap-2 pt-2">
              <Skeleton className="h-9 w-24 motion-reduce:animate-none" />
              <Skeleton className="h-9 w-24 motion-reduce:animate-none" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (loadError && reviews.length === 0) {
    return (
      <ListErrorPanel noun="reviews" onRetry={() => load()} />
    );
  }

  if (reviews.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-card/50 px-6 py-12 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground mb-3">
          <MessageSquareOff className="size-6" aria-hidden="true" />
        </div>
        <h3 className="text-base font-semibold text-foreground">No customer reviews yet</h3>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground leading-relaxed">
          Reviews from verified buyers will appear here for moderation, seller replies, and audits.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <h2 className="sr-only">Reviews</h2>
      {reviews.slice(0, visibleCount).map((review) => {
        const rating = Math.min(5, Math.max(0, Math.round(review.rating) || 0));
        const busy = busyId === review.id;
        const who = review.customerName || "Customer";
        return (
          <article
            key={review.id}
            aria-busy={busy}
            className="flex min-w-0 flex-col gap-3.5 rounded-xl border border-border/70 bg-card p-5 shadow-xs transition-colors motion-reduce:transition-none hover:border-border"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground uppercase">
                  {who.slice(0, 2)}
                </div>
                <span className="min-w-0 break-words font-semibold text-foreground">{who}</span>
                {review.verifiedPurchase && <StatusPill tone="success">Verified purchase</StatusPill>}
                {review.flagged && <StatusPill tone="danger">Flagged for review</StatusPill>}
                {review.hiddenAt && <Badge variant="secondary">Hidden</Badge>}
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">{formatDate(review.createdAt, timezone)}</span>
            </div>

            <div className="flex items-center gap-1" role="img" aria-label={`Rated ${rating} out of 5 stars`}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Star
                  key={i}
                  aria-hidden="true"
                  className={cn("size-4", i < rating ? "fill-warning text-warning-ink" : "text-muted-foreground/30")}
                />
              ))}
              <span className="ml-1.5 text-xs font-medium text-muted-foreground">{rating}.0</span>
            </div>

            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90">{review.body}</p>

            {review.tenantResponse && (
              <div className="rounded-lg border-l-2 border-primary bg-muted/30 p-3.5 text-sm">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-primary mb-1">
                  <CornerDownRight className="size-3.5" aria-hidden="true" />
                  <span>Your public response</span>
                </div>
                <p className="whitespace-pre-line break-words text-muted-foreground leading-relaxed">{review.tenantResponse}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/40">
              <Button
                size="sm"
                variant="outline"
                className={cn("min-h-11 sm:min-h-9 px-3 active:scale-95 transition-all motion-reduce:transition-none", FOCUS)}
                disabled={busy}
                onClick={() => void handleToggleHide(review)}
              >
                {review.hiddenAt ? <Eye className="size-4 mr-1.5" aria-hidden="true" /> : <EyeOff className="size-4 mr-1.5" aria-hidden="true" />}
                {review.hiddenAt ? "Restore" : "Hide"}
                <span className="sr-only"> review by {who}</span>
              </Button>
              <Button
                size="sm"
                variant="destructive"
                className={cn("min-h-11 sm:min-h-9 px-3 active:scale-95 transition-all motion-reduce:transition-none", FOCUS)}
                disabled={busy}
                onClick={() => setDeleteTarget(review)}
              >
                <Trash2 className="size-4 mr-1.5" aria-hidden="true" />
                Delete
                <span className="sr-only"> review by {who}</span>
              </Button>
              {busy && <Loader2 className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />}
            </div>

            <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-start">
              <Textarea
                aria-label={`Public response to the review by ${who}`}
                placeholder="Write a public seller response…"
                value={respondDrafts[review.id] ?? review.tenantResponse ?? ""}
                onChange={(e) => setRespondDrafts((d) => ({ ...d, [review.id]: e.target.value }))}
                rows={2}
                maxLength={2000}
                className={cn("flex-1 text-sm resize-none", FOCUS)}
              />
              <Button
                size="sm"
                className={cn("min-h-11 sm:min-h-9 active:scale-95 transition-all motion-reduce:transition-none shrink-0", FOCUS)}
                disabled={busy || !respondDrafts[review.id]?.trim()}
                onClick={() => void handleRespond(review)}
              >
                {review.tenantResponse ? "Update response" : "Post response"}
              </Button>
            </div>
          </article>
        );
      })}

      {reviews.length > visibleCount && (
        <div className="flex flex-col items-center gap-2 py-3">
          <p className="text-xs text-muted-foreground">Showing {visibleCount.toLocaleString("en-US")} of {reviews.length.toLocaleString("en-US")} reviews.</p>
          <Button
            type="button"
            variant="outline"
            className={cn("min-h-11 sm:min-h-9 px-4 active:scale-95 transition-all motion-reduce:transition-none", FOCUS)}
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
          >
            Show more reviews
          </Button>
        </div>
      )}

      <HideReviewDialog open={hideTarget !== null} busy={busyId !== null} onCancel={() => setHideTarget(null)} onConfirm={(reason, note) => hideTarget && void handleToggleHide(hideTarget, { reason, note })} />

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader className="gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-destructive/10 text-destructive dark:bg-destructive/20">
                <Trash2 className="size-4.5" aria-hidden="true" />
              </div>
              <AlertDialogTitle className="text-lg font-semibold tracking-tight">Delete this review?</AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-sm text-muted-foreground leading-relaxed">
              The review by <span className="font-medium text-foreground">{deleteTarget?.customerName || "this customer"}</span> will be permanently removed along with your response. To keep the audit record but stop showing it on the storefront, choose <span className="font-medium text-foreground">Hide</span> instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-2">
            <AlertDialogCancel className={cn("min-h-11 sm:min-h-9", FOCUS)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className={cn("min-h-11 sm:min-h-9 active:scale-95 transition-all motion-reduce:transition-none", FOCUS)}
              onClick={() => deleteTarget && void handleDelete(deleteTarget)}
            >
              Delete review
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
