"use client";

import { Button } from "@/components/ui/button";

/** Shown when a save was refused because someone else saved first (409 stale_edit). Reload shows their version; "Save anyway" deliberately overwrites it. */
export function StaleEditBanner({ message, onReload, onOverwrite, busy }: { message: string; onReload: () => void; onOverwrite?: () => void; busy?: boolean }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-warning-ink sm:flex-row sm:items-center sm:justify-between">
      <p className="min-w-0">{message}</p>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onReload} disabled={busy}>Reload latest</Button>
        {onOverwrite && (
          <Button type="button" size="sm" variant="ghost" onClick={onOverwrite} disabled={busy}>Save my version anyway</Button>
        )}
      </div>
    </div>
  );
}

/** True for the API's stale-edit refusal. */
export function isStaleEdit(status: number, body: unknown): boolean {
  return status === 409 && !!body && typeof body === "object" && (body as { error?: unknown }).error === "stale_edit";
}
