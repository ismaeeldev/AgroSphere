"use client";

import { useRef, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { FEEDBACK_REASONS, type FeedbackRating, type FeedbackReason } from "@/lib/ai/chat/feedback-shared";
import { cn } from "@/lib/utils";

// RAG-2 - thumbs up/down (+ optional one-tap reason after a thumbs down) under an assistant answer.
// 44px targets, aria-pressed toggles, a polite live region for the outcome, fully keyboard operable (plain buttons).
// The vote is sent to /api/chat/feedback (CSRF origin check + per-identity rate limit + tenant RLS on the server).

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

type Send = (body: { messageId: string; rating: FeedbackRating | "clear"; reason?: FeedbackReason }) => Promise<{ ok: boolean; message?: string }>;

async function defaultSend(body: { messageId: string; rating: FeedbackRating | "clear"; reason?: FeedbackReason }) {
  try {
    const res = await fetch("/api/chat/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.ok) return { ok: true };
    const j = (await res.json().catch(() => null)) as { message?: string } | null;
    return { ok: false, message: j?.message ?? "Could not save your feedback." };
  } catch {
    return { ok: false, message: "Could not save your feedback." };
  }
}

export function FeedbackControls({
  messageId,
  initial = null,
  send = defaultSend,
  disabled = false,
}: {
  messageId: string;
  initial?: FeedbackRating | null;
  send?: Send;
  disabled?: boolean;
}) {
  const [rating, setRating] = useState<FeedbackRating | null>(initial);
  const [reason, setReason] = useState<FeedbackReason | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const busyRef = useRef(false);

  async function vote(next: FeedbackRating, why?: FeedbackReason) {
    if (busyRef.current || disabled) return;
    const clearing = !why && rating === next;
    const body = clearing ? { messageId, rating: "clear" as const } : { messageId, rating: next, ...(why ? { reason: why } : {}) };
    busyRef.current = true;
    setBusy(true);
    const r = await send(body);
    busyRef.current = false;
    setBusy(false);
    if (!r.ok) {
      setNote(r.message ?? "Could not save your feedback.");
      return;
    }
    if (clearing) {
      setRating(null);
      setReason(null);
      setNote("Feedback removed.");
    } else {
      setRating(next);
      if (why) setReason(why);
      else if (next === "up") setReason(null);
      setNote(next === "up" ? "Thanks for your feedback." : why ? "Thanks. We will use this to improve." : "Thanks. Tell us what was wrong, if you like.");
    }
  }

  const btn = (kind: FeedbackRating, label: string, Icon: typeof ThumbsUp) => (
    <button
      type="button"
      aria-pressed={rating === kind}
      aria-label={label}
      title={label}
      disabled={busy || disabled}
      onClick={() => void vote(kind)}
      className={cn(
        "inline-flex size-11 items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-muted/70 hover:text-foreground active:scale-95 disabled:opacity-50 motion-reduce:transition-none",
        rating === kind && "bg-muted text-foreground shadow-2xs",
        FOCUS,
      )}
    >
      <Icon className={cn("size-4", rating === kind && "fill-current")} aria-hidden="true" />
    </button>
  );

  return (
    <div className="-mt-1" data-testid="answer-feedback">
      <div role="group" aria-label="Rate this answer" className="flex items-center gap-1">
        {btn("up", "Good answer", ThumbsUp)}
        {btn("down", "Bad answer", ThumbsDown)}
        <span role="status" aria-live="polite" className="ml-1 min-w-0 text-xs text-muted-foreground">
          {note}
        </span>
      </div>
      {rating === "down" && (
        <div role="group" aria-label="What was wrong with this answer? (optional)" className="mt-1.5 flex flex-wrap gap-2">
          {FEEDBACK_REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={reason === r.value}
              disabled={busy || disabled}
              onClick={() => void vote("down", r.value)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border border-border/80 bg-background/80 px-3.5 text-xs font-medium text-foreground shadow-2xs backdrop-blur-xs transition-all duration-150 hover:border-primary/40 hover:bg-muted/60 active:scale-95 disabled:opacity-50 motion-reduce:transition-none",
                reason === r.value && "border-primary bg-primary/10 text-primary-ink",
                FOCUS,
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
