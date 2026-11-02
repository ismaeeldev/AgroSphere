"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import type { AgentRowDTO } from "@/lib/agents/shared";
import { FOCUS_RING } from "./ListingFields";

// Officer identity fields are shared across companies and have no tenant-side edit path (SRS
// 3.6.2a). This is the whole tenant-side correction path: describe what's wrong; platform staff fix it.
export function CorrectionFlagDialog({
  agent,
  onOpenChange,
  onFlagged,
}: {
  agent: AgentRowDTO | null;
  onOpenChange: (open: boolean) => void;
  onFlagged: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!agent) return;
    const t = setTimeout(() => {
      setNote("");
      setError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [agent]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!agent || submitting) return;
    if (note.trim().length < 3) {
      setError("Describe what needs to be corrected, e.g. “Phone number is outdated — new one is 0300 1234567”.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/dashboard/agents/${agent.id}/flag-correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: note.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiErr = parseApiError(body);
        if (apiErr.error === "validation_error") setError(apiErr.message);
        else if (apiErr.error === "correction_already_pending") {
          toast.info("A correction is already pending review for this officer.");
          onFlagged();
          onOpenChange(false);
        } else setError(apiErrorMessage(apiErr, "Couldn't flag the correction."));
        return;
      }
      toast.success("Flagged for platform review");
      onFlagged();
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, "Couldn't flag the correction — check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!agent} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Flag a correction</DialogTitle>
          <DialogDescription>
            {agent?.name}&apos;s details are shared with other companies, so you can&apos;t edit them directly. Tell platform staff what&apos;s wrong and they&apos;ll fix it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="flag-note">What needs to be corrected?</Label>
            <Textarea
              id="flag-note"
              autoFocus
              rows={4}
              maxLength={500}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError(null);
              }}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? "flag-note-err" : undefined}
              className={cn(FOCUS_RING, error && "border-destructive")}
            />
            {error && (
              <p id="flag-note-err" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting} className={FOCUS_RING}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Sending…
                </>
              ) : (
                "Flag for review"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
