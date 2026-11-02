"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Star, Loader2, EyeOff, Eye, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { parseApiError } from "@/lib/api-error";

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
}

// Module 6.4 — Reviews moderation tab on the product edit page. Rating stars, reviewer name,
// body, submitted date, verified-purchase badge, Flagged badge (see the API route's doc comment
// for the honest, simple heuristic behind that flag), Hide/Restore/Delete actions, and an inline
// Respond field posting ProductReview.tenantResponse.
export function ReviewsModerationTab({ productId }: ReviewsModerationTabProps) {
  const [loading, setLoading] = useState(true);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [respondDrafts, setRespondDrafts] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews`);
      const body = await res.json();
      setReviews(body.reviews ?? []);
    } catch {
      toast.error("Could not load reviews.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timeout = setTimeout(() => void load(), 0);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is stable across renders; same convention as CategoriesGridClient.tsx
  }, [productId]);

  async function handleToggleHide(review: ReviewRow) {
    setBusyId(review.id);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews/${review.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: review.hiddenAt ? "restore" : "hide" }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success(review.hiddenAt ? "Review restored." : "Review hidden.");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update review.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(review: ReviewRow) {
    setBusyId(review.id);
    try {
      const res = await fetch(`/api/dashboard/products/${productId}/reviews/${review.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      toast.success("Review deleted.");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete review.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRespond(review: ReviewRow) {
    const responseText = respondDrafts[review.id]?.trim();
    if (!responseText) return;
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
      setRespondDrafts((d) => ({ ...d, [review.id]: "" }));
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not post response.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (reviews.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No reviews yet for this product.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      {reviews.map((review) => (
        <div key={review.id} className="flex flex-col gap-2 rounded-lg border p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-medium">{review.customerName}</span>
              {review.verifiedPurchase && <Badge className="bg-success/20 text-success">Verified purchase</Badge>}
              {review.flagged && <Badge className="bg-destructive/10 text-destructive">Flagged for review</Badge>}
              {review.hiddenAt && <Badge className="bg-muted text-muted-foreground">Hidden</Badge>}
            </div>
            <span className="text-xs text-muted-foreground">{new Date(review.createdAt).toLocaleDateString()}</span>
          </div>
          <div className="flex items-center gap-0.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Star key={i} className={`h-4 w-4 ${i < review.rating ? "fill-warning text-warning" : "text-muted-foreground"}`} />
            ))}
          </div>
          <p className="text-sm">{review.body}</p>
          {review.tenantResponse && (
            <div className="rounded-md bg-muted/50 p-2 text-sm">
              <span className="font-medium">Your response: </span>
              {review.tenantResponse}
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={busyId === review.id} onClick={() => void handleToggleHide(review)}>
              {review.hiddenAt ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              {review.hiddenAt ? "Restore" : "Hide"}
            </Button>
            <Button size="sm" variant="destructive" disabled={busyId === review.id} onClick={() => void handleDelete(review)}>
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Textarea
              aria-label="Public response to this review"
              placeholder="Write a public response…"
              value={respondDrafts[review.id] ?? review.tenantResponse ?? ""}
              onChange={(e) => setRespondDrafts((d) => ({ ...d, [review.id]: e.target.value }))}
              rows={1}
              className="flex-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            />
            <Button
              size="sm"
              disabled={busyId === review.id || !respondDrafts[review.id]?.trim()}
              onClick={() => void handleRespond(review)}
            >
              {review.tenantResponse ? "Update" : "Respond"}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
