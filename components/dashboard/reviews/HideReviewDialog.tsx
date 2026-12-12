"use client";

import { useState } from "react";
import { EyeOff, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { HIDE_REASONS, HIDE_REASON_LABELS, type HideReason } from "@/lib/reviews/hide-reason";
import { cn } from "@/lib/utils";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** F-445: choose why a review is being hidden. The reason is stored in the audit log. */
export function HideReviewDialog({
  open,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: HideReason, note: string) => void;
}) {
  const [reason, setReason] = useState<HideReason | "">("");
  const [note, setNote] = useState("");
  const needsNote = reason === "other";
  const ready = reason !== "" && (!needsNote || note.trim().length > 0);

  const handleOpenChange = (o: boolean) => {
    if (!o) {
      setReason("");
      setNote("");
      onCancel();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-lg bg-warning/15 text-warning-ink dark:bg-warning/20">
              <EyeOff className="size-4.5" aria-hidden="true" />
            </div>
            <DialogTitle className="text-lg font-semibold tracking-tight">Hide this review</DialogTitle>
          </div>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            Customers will no longer see this review and it will be excluded from the product’s rating. Honest negative reviews should remain visible; please select the reason for moderation.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-1">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              Moderation Reason
            </legend>
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Moderation reason">
              {HIDE_REASONS.map((r) => {
                const isSelected = reason === r;
                return (
                  <label
                    key={r}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors motion-reduce:transition-none",
                      isSelected
                        ? "border-primary bg-primary/5 text-foreground font-medium shadow-xs"
                        : "border-border/70 bg-card hover:bg-accent/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <input
                      type="radio"
                      name="hide-reason"
                      value={r}
                      checked={isSelected}
                      onChange={() => setReason(r)}
                      className={cn("size-4 text-primary accent-primary", FOCUS_RING)}
                    />
                    <span className="flex-1">{HIDE_REASON_LABELS[r]}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="hide-review-note" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Audit Note {needsNote ? <span className="text-destructive font-normal">(Required)</span> : <span className="font-normal">(Optional)</span>}
              </Label>
              <span className="text-xs tabular-nums text-muted-foreground">
                {note.length}/300
              </span>
            </div>
            <Textarea
              id="hide-review-note"
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 300))}
              rows={3}
              placeholder={needsNote ? "Explain why this review violates policies…" : "Add internal moderation notes…"}
              className={cn("resize-none text-sm", FOCUS_RING)}
            />
          </div>

          {needsNote && !note.trim() && (
            <div className="flex items-center gap-2 rounded-md bg-warning/10 p-2.5 text-xs text-warning-ink dark:bg-warning/20">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              <span>A note is required when selecting &ldquo;Other&rdquo; to explain the moderation decision.</span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2 sticky -bottom-6 z-10 -mx-6 -mb-6 border-t bg-card px-6 py-4 sm:-bottom-7 sm:-mx-7 sm:-mb-7 sm:px-7 max-sm:-bottom-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:-mb-[calc(1.5rem+env(safe-area-inset-bottom))] max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <DialogClose render={<Button type="button" variant="ghost" className={cn("min-h-11 sm:min-h-9", FOCUS_RING)} />}>
            Cancel
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            loading={busy}
            disabled={!ready}
            onClick={() => ready && onConfirm(reason as HideReason, note.trim())}
            className={cn("min-h-11 sm:min-h-9 active:scale-95 transition-all motion-reduce:transition-none", FOCUS_RING)}
          >
            Hide review
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
