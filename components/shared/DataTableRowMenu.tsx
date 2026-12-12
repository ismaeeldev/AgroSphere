"use client";

import Link from "next/link";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/** One entry of a row's actions menu: a link (`href`) or a handler (`onSelect`). */
export interface RowAction {
  label: string;
  href?: string;
  onSelect?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Draw a divider above this entry (group destructive or secondary actions). */
  separatorBefore?: boolean;
}

/**
 * Kebab menu for a table row / mobile card. The trigger names the row ("Actions for order #ABC") so a screen reader
 * can tell the identical buttons apart; Esc closes and focus returns to the trigger (base-ui Menu).
 */
export function RowMenu({ actions, label, className }: { actions: RowAction[]; label: string; className?: string }) {
  if (actions.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className={cn(
          "inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none transition-all duration-150 hover:bg-muted/80 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-muted data-popup-open:text-foreground motion-reduce:transition-none md:size-8",
          className,
        )}
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48 shadow-xl [&_[role=menuitem]]:whitespace-nowrap">
        {actions.map((a) => (
          <div key={a.label} className="contents">
            {a.separatorBefore && <DropdownMenuSeparator />}
            {a.href ? (
              <DropdownMenuItem disabled={a.disabled} variant={a.destructive ? "destructive" : "default"} render={<Link href={a.href} />}>
                {a.label}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled={a.disabled} variant={a.destructive ? "destructive" : "default"} onClick={() => a.onSelect?.()}>
                {a.label}
              </DropdownMenuItem>
            )}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
