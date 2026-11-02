"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { TOGGLEABLE_PAGE_INFO, TOGGLEABLE_PAGE_KEYS, type ToggleablePageKey } from "@/lib/cms/shared";
import { FOCUS_RING, cmsRequest } from "./cms-client";
import { cn } from "@/lib/utils";

// Module 9.6 (SRS 3.10.3) - EXACTLY four rows. The mandatory commerce pages are deliberately absent
// from this list (not shown disabled).
export function PagesEditor({ initial }: { initial: Record<ToggleablePageKey, boolean> }) {
  const [enabled, setEnabled] = useState(initial);
  const [pending, setPending] = useState<ToggleablePageKey | null>(null);

  async function toggle(key: ToggleablePageKey, next: boolean) {
    const prev = enabled[key];
    setEnabled((s) => ({ ...s, [key]: next }));
    setPending(key);
    const res = await cmsRequest<unknown>("/api/dashboard/settings/pages", "PUT", { pageKey: key, isEnabled: next });
    setPending(null);
    if (!res.ok) {
      setEnabled((s) => ({ ...s, [key]: prev }));
      toast.error(res.error.message);
      return;
    }
    toast.success(`${TOGGLEABLE_PAGE_INFO[key].label} is now ${next ? "visible" : "hidden"} on your storefront.`);
  }

  return (
    <ul className="max-w-2xl divide-y rounded-xl border bg-card" aria-label="Optional storefront pages">
      {TOGGLEABLE_PAGE_KEYS.map((key) => {
        const info = TOGGLEABLE_PAGE_INFO[key];
        const id = `toggle-${key}`;
        return (
          <li key={key} className="flex items-start justify-between gap-4 p-4" data-testid="page-toggle-row">
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor={id} className="text-sm font-medium">
                {info.label}
              </Label>
              <p className="text-xs text-muted-foreground">{info.description}</p>
            </div>
            <Switch
              id={id}
              checked={enabled[key]}
              disabled={pending === key}
              onCheckedChange={(v) => void toggle(key, v)}
              aria-label={`${info.label} page visible`}
              className={cn("mt-0.5", FOCUS_RING)}
            />
          </li>
        );
      })}
    </ul>
  );
}
