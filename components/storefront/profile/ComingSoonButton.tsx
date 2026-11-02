"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// Module 10.5 - shared shell for the two forward-provisioned order actions. While `enabled` is
// false the button carries the native `disabled` attribute (never CSS-only) and sits inside a
// focusable <span tabIndex={0}> so the Tooltip still fires on hover AND keyboard focus.
export function ComingSoonButton({
  enabled,
  label,
  tooltip,
  icon,
  onClick,
  ariaLabel,
}: {
  enabled: boolean;
  label: string;
  tooltip: string;
  icon: ReactNode;
  onClick?: () => void;
  ariaLabel: string;
}) {
  if (enabled) {
    return (
      <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-0" onClick={onClick} aria-label={ariaLabel}>
        {icon}
        {label}
      </Button>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className="inline-flex rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        }
      >
        <Button type="button" variant="outline" size="sm" disabled className="min-h-11 cursor-not-allowed opacity-50 md:min-h-0" aria-label={`${ariaLabel} (coming soon)`}>
          {icon}
          {label}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}
