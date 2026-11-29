"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/dashboard/ui/Field";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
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
        } else {
          const message = apiErrorMessage(apiErr, "Couldn't flag the correction.");
          setError(message);
          toast.error(message);
        }
        return;
      }
      toast.success("Flagged for platform review");
      onFlagged();
      onOpenChange(false);
    } catch (err) {
      const message = apiErrorMessage(err, "Couldn't flag the correction — check your connection and try again.");
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!agent} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
        <DialogHeader>
          <DialogTitle>Flag a correction</DialogTitle>
          <DialogDescription>
            {agent?.name}&apos;s details are shared with other companies, so you can&apos;t edit them directly. Tell platform staff what&apos;s wrong and they&apos;ll fix it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="What needs to be corrected?" hint={`${note.length}/500`} error={error}>
            {(p) => (
              <Textarea
                {...p}
                autoFocus
                rows={4}
                maxLength={500}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setError(null);
                }}
                className={cn("rounded-xl border-border/80 bg-muted/15 shadow-2xs transition-colors duration-150 focus:bg-background motion-reduce:transition-none", FOCUS_RING)}
              />
            )}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" className={cn("rounded-xl", FOCUS_RING)} />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting} className={cn("rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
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
