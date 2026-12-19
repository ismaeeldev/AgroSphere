import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";

// Module 17.2 primitive: the lock chip shown on a locked region (live products, cart, checkout, auth forms). 17.16 section 2: bg-muted text-muted-foreground.
export function LockedChip({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn("inline-flex min-h-6 items-center gap-1.5 rounded-full bg-muted px-2.5 text-xs font-medium text-muted-foreground", className)}>
      <Lock className="size-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}
