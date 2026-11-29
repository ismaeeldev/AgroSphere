import { cn } from "@/lib/utils";
import { fmtDate } from "./TicketBits";

export interface ThreadMessage {
  id: string;
  fromStaff: boolean;
  internal?: boolean;
  author: string;
  body: string;
  createdAt: string;
}

// Module 13.4 - append-only thread. Bodies render as escaped text children with whitespace preserved (never HTML).
// The list is an aria-live region so a newly arrived reply is announced.
export function Thread({ first, replies }: { first: ThreadMessage; replies: ThreadMessage[] }) {
  const all = [first, ...replies];
  return (
    <ol className="flex flex-col gap-3.5" aria-live="polite" aria-label="Conversation">
      {all.map((m) => (
        <li key={m.id} className={cn("rounded-xl border p-4.5 shadow-2xs backdrop-blur-xs", m.internal ? "border-dashed border-amber-500/50 bg-amber-500/10" : m.fromStaff ? "border-primary/25 bg-primary/5" : "border-border/80 bg-card/70")}>
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{m.author}{m.internal ? " (not visible to the tenant)" : ""}</span>
            <time className="font-mono text-xs tabular-nums text-muted-foreground" dateTime={m.createdAt}>{fmtDate(m.createdAt)}</time>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">{m.body}</p>
        </li>
      ))}
    </ol>
  );
}
