"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { parseListingInput, type AgentField, type AgentRowDTO } from "@/lib/agents/shared";
import { EMPTY_LISTING_VALUES, FOCUS_RING, ListingFields, type ListingFormValues } from "./ListingFields";
import { OfficerAvatar } from "./OfficerAvatar";

// Edit = THIS tenant's listing fields only (role, coverage point, availability). The officer's
// identity (name/phone/photo/specializations) is shown read-only as context; changing it is the
// "Flag correction" flow, never a form field.
export function EditListingDialog({
  agent,
  onOpenChange,
  onSaved,
}: {
  agent: AgentRowDTO | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (updated: AgentRowDTO) => void;
}) {
  const [values, setValues] = useState<ListingFormValues>(EMPTY_LISTING_VALUES);
  const [error, setError] = useState<{ field: AgentField; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!agent) return;
    const t = setTimeout(() => {
      setValues({ role: agent.role, lat: String(agent.lat), lng: String(agent.lng), availability: agent.availability });
      setError(null);
    }, 0);
    return () => clearTimeout(t);
  }, [agent]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!agent || submitting) return;
    const parsed = parseListingInput(values);
    if (!parsed.ok) {
      setError({ field: parsed.field, message: parsed.message });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/dashboard/agents/${agent.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiErr = parseApiError(body);
        if (typeof apiErr.field === "string") setError({ field: apiErr.field as AgentField, message: apiErr.message });
        else toast.error(apiErrorMessage(apiErr, "Couldn't save the listing."));
        return;
      }
      toast.success("Listing updated.");
      onSaved(body.agent as AgentRowDTO);
      onOpenChange(false);
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't save the listing — check your connection and try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!agent} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
        <DialogHeader>
          <DialogTitle>Edit listing</DialogTitle>
          <DialogDescription>These details apply to your company&apos;s listing only.</DialogDescription>
        </DialogHeader>
        {agent && (
          <div className="flex items-center gap-3.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 shadow-2xs">
            <OfficerAvatar name={agent.name} image={agent.image} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{agent.name}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">Identity details are shared and can&apos;t be edited here. Use Flag correction instead.</p>
            </div>
          </div>
        )}
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <ListingFields values={values} onChange={setValues} error={error} onClearError={(f) => setError((c) => (c?.field === f ? null : c))} idPrefix="edit-listing" autoFocusRole />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" className={cn("rounded-xl", FOCUS_RING)} />}>Cancel</DialogClose>
            <Button type="submit" disabled={submitting} className={cn("rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                "Save changes"
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
