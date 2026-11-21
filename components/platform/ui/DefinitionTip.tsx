"use client";

import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Keyboard- and touch-reachable metric definition (a native `title` is hover-only). Place it as a sibling of a link/card, never inside one. */
export function DefinitionTip({ label, definition, className }: { label: string; definition: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<button type="button" aria-label={`Definition of ${label}`} className={className ?? "absolute end-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"} />}>
        <Info className="size-3.5" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{definition}</TooltipContent>
    </Tooltip>
  );
}
