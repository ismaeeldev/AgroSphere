"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import type { ShortcutAction } from "@/lib/editor/shortcuts";
import { cn } from "@/lib/utils";
import { ShortcutHint } from "./ShortcutHint";

// Module 17.2 primitive: an icon (or icon + text) control with a tooltip that shows its shortcut. An icon-only button always gets an aria-label.
export function ToolbarButton({
  label,
  icon,
  action,
  children,
  className,
  pressed,
  ...rest
}: { label: string; icon?: ReactNode; action?: ShortcutAction; pressed?: boolean } & Omit<ComponentProps<typeof Button>, "aria-label">) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size={children ? "default" : "icon"}
            aria-label={label}
            aria-pressed={pressed}
            className={cn(FOCUS_RING, "h-9 rounded-lg", pressed && "bg-muted", className)}
            {...rest}
          />
        }
      >
        {icon}
        {children}
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        <span>{label}</span>
        {action ? <ShortcutHint action={action} /> : null}
      </TooltipContent>
    </Tooltip>
  );
}
