import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  secondaryAction?: { label: string; onClick: () => void };
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 text-center py-16 px-4 rounded-xl border border-dashed bg-card/40",
        className
      )}
    >
      <div className="rounded-2xl bg-muted/70 p-4 text-muted-foreground ring-1 ring-border/50">
        <Icon className="size-8" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <p className="font-heading text-base font-semibold text-foreground sm:text-lg">
          {title}
        </p>
        {description && (
          <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {(action || secondaryAction) && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2.5">
          {action && (
            <Button
              onClick={action.onClick}
              className="min-h-[40px] px-4 font-medium transition-transform active:scale-[0.98]"
            >
              {action.label}
            </Button>
          )}
          {secondaryAction && (
            <Button
              variant="outline"
              onClick={secondaryAction.onClick}
              className="min-h-[40px] px-4 font-medium transition-transform active:scale-[0.98]"
            >
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
