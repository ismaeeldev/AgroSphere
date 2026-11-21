"use client";

import { Button } from "@/components/ui/button";

export function RetryButton({ onRetry }: { onRetry?: () => void }) {
  return (
    <Button type="button" variant="outline" className="min-h-11" onClick={() => (onRetry ? onRetry() : window.location.reload())}>
      Retry
    </Button>
  );
}
