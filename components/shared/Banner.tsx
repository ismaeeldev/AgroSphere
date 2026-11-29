"use client";

import { X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** In-flow banner: an Alert with an optional action and a dismiss button (44px target). Dismissal state belongs to the caller. */
export function Banner({
  variant = "info", title, children, action, onDismiss,
}: {
  variant?: "default" | "info" | "success" | "warning" | "destructive";
  title: string;
  children?: React.ReactNode;
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
}) {
  return (
    <Alert variant={variant} className="pe-12">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {children && <p>{children}</p>}
        {action && <Button variant="outline" size="sm" className="mt-1 min-h-9 max-md:min-h-11" onClick={action.onClick}>{action.label}</Button>}
      </AlertDescription>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={`Dismiss: ${title}`}
          className="absolute end-1 top-1 inline-flex size-11 items-center justify-center rounded-md outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </Alert>
  );
}
