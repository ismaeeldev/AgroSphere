import * as React from "react";
import { cn } from "@/lib/utils";

export interface TimelineEntry {
  id: string;
  at: string;
  title: string;
  actor?: string;
  detail?: React.ReactNode;
  tone?: "default" | "success" | "warning" | "danger";
}
const TONE = { default: "bg-muted-foreground/50", success: "bg-success-ink", warning: "bg-warning-ink", danger: "bg-destructive" } as const;

/** Audit / event timeline. Server-safe (no hooks). Time is a real <time>; tone is never the only carrier of meaning. */
export function Timeline({ entries, emptyText = "No events recorded." }: { entries: TimelineEntry[]; emptyText?: string }) {
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ol className="relative flex flex-col gap-4 border-s border-border ps-5" aria-label="Event timeline">
      {entries.map((e) => (
        <li key={e.id} className="relative min-w-0">
          <span aria-hidden="true" className={cn("absolute -start-[25px] top-1.5 size-2 rounded-full ring-4 ring-background", TONE[e.tone ?? "default"])} />
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{e.title}</p>
          <p className="text-xs text-muted-foreground">
            <time dateTime={e.at} className="tabular-nums">{new Date(e.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })}</time>
            {e.actor ? <> · <span className="[overflow-wrap:anywhere]">{e.actor}</span></> : null}
          </p>
          {e.detail ? <div className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{e.detail}</div> : null}
        </li>
      ))}
    </ol>
  );
}
