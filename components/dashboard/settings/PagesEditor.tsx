"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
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
    if (pending) return; // a save is in flight (the switch stays focusable instead of being disabled)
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
    <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs" aria-label="Optional storefront pages">
      {TOGGLEABLE_PAGE_KEYS.map((key) => {
        const info = TOGGLEABLE_PAGE_INFO[key];
        const id = `toggle-${key}`;
        return (
          <li key={key} className="flex items-start justify-between gap-4 p-4 transition-colors duration-150 hover:bg-muted/25 sm:p-5 motion-reduce:transition-none" data-testid="page-toggle-row">
            <div className="min-w-0 space-y-1">
              <Label htmlFor={id} className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
                {info.label}
                <span className={cn("rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider shadow-2xs", enabled[key] ? "border-success/30 bg-success/15 text-success-ink" : "border-border/70 bg-muted/60 text-muted-foreground")}>{enabled[key] ? "Visible" : "Hidden"}</span>
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">{info.description}</p>
            </div>
            <Switch
              id={id}
              checked={enabled[key]}
              aria-busy={pending === key}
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
