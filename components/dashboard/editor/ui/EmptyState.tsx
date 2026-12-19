import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Module 17.2 primitive: one sentence and one action (17.16 section 6, item 6).
export function EmptyState({ icon, text, action, className }: { icon?: ReactNode; text: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-3 rounded-xl border border-dashed bg-[var(--ed-surface-sunken)] p-6 text-center", className)}>
      {icon ? <span className="text-muted-foreground" aria-hidden="true">{icon}</span> : (
        <svg aria-hidden="true" viewBox="0 0 64 40" className="h-10 w-16 text-muted-foreground/60" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="6" y="4" width="52" height="32" rx="6" className="fill-[var(--ed-surface-sunken)]" />
          <rect x="12" y="10" width="20" height="4" rx="2" className="fill-current stroke-none opacity-60" />
          <rect x="12" y="18" width="40" height="3" rx="1.5" className="fill-current stroke-none opacity-30" />
          <rect x="12" y="25" width="28" height="3" rx="1.5" className="fill-current stroke-none opacity-30" />
          <circle cx="50" cy="12" r="3" className="stroke-primary" />
        </svg>
      )}
      <p className="max-w-[28ch] text-sm text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}
