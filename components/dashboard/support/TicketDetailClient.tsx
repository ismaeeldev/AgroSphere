"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/dashboard/ui/Field";
import { FormError } from "@/components/shared/FormError";
import { Textarea } from "@/components/ui/textarea";
import { PriorityMark, StatusBadge, TypeBadge } from "@/components/support/TicketBits";
import { Thread } from "@/components/support/Thread";
import type { TenantTicketDetail } from "@/lib/support/tenant-service";

export function TicketDetailClient({ ticket }: { ticket: TenantTicketDetail }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const closed = ticket.status === "closed";

  async function call(path: string, payload: unknown, success?: string): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard/support/${ticket.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        const msg = j?.message ?? "That did not work. Please try again.";
        setError(msg);
        toast.error(msg);
        return false;
      }
      router.refresh();
      if (success) toast.success(success);
      return true;
    } catch {
      setError("Network error. Please try again.");
      toast.error("Network error - nothing was changed. Please try again.");
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 max-w-3xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={ticket.status} />
        <TypeBadge type={ticket.type} />
        <PriorityMark priority={ticket.priority} />
      </div>
      <Thread first={{ id: "first", fromStaff: false, author: "You", body: ticket.body, createdAt: ticket.createdAt }} replies={ticket.replies} />
      {!closed && (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (text.trim() && (await call("replies", { body: text }, "Reply sent."))) setText("");
          }}
        >
          <Field label="Reply" labelAside={<span className="font-mono text-xs tabular-nums text-muted-foreground">{text.length}/5000</span>}>
            {(p) => <Textarea {...p} className="min-h-24 rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background" value={text} maxLength={5000} onChange={(e) => setText(e.target.value)} />}
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" className="min-h-11 min-w-28 rounded-xl shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none md:min-h-9" disabled={busy || !text.trim()} title={!text.trim() ? "Write a reply first" : undefined}>
              {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {busy ? "Sending…" : "Send reply"}
            </Button>
            {ticket.status === "resolved" && <p className="self-center text-xs text-muted-foreground">Replying reopens this ticket and restarts the response timer.</p>}
          </div>
        </form>
      )}
      {closed && <p className="text-sm text-muted-foreground">This ticket is closed. Raise a new ticket from the Support page if you still need help.</p>}
      <FormError message={error} />
    </div>
  );
}
