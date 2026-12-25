"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Monitor, Paintbrush, PencilLine, type LucideIcon } from "lucide-react";
import { t, type StringId } from "@/lib/editor/strings";
import { cn } from "@/lib/utils";

export type InspectorTab = "content" | "style" | "device";
const TABS: { id: InspectorTab; label: StringId; icon: LucideIcon }[] = [
  { id: "content", label: "insp.tab.content", icon: PencilLine },
  { id: "style", label: "insp.tab.style", icon: Paintbrush },
  { id: "device", label: "insp.tab.device", icon: Monitor },
];

/** UI polish 2: Content / Style / Device as real ARIA tabs (roving tabindex, Arrow / Home / End). Only the active panel is mounted. */
export function InspectorTabs({ panels, field, tabs = TABS.map((x) => x.id) }: { panels: Record<InspectorTab, ReactNode>; field: string | null; tabs?: InspectorTab[] }) {
  const uid = useId();
  const [tab, setTab] = useState<InspectorTab>("content");
  // picking a field on the canvas brings the Content tab forward (derived during render: no remount, so the content panel keeps its state)
  const [seenField, setSeenField] = useState(field);
  if (field !== seenField) { setSeenField(field); if (field) setTab("content"); }
  const refs = useRef<Partial<Record<InspectorTab, HTMLButtonElement | null>>>({});
  const list = TABS.filter((x) => tabs.includes(x.id));
  const onKey = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowRight" ? (i + 1) % list.length : e.key === "ArrowLeft" ? (i - 1 + list.length) % list.length : e.key === "Home" ? 0 : e.key === "End" ? list.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setTab(list[to].id);
    refs.current[list[to].id]?.focus();
  };
  return (
    <div className="flex flex-col gap-4">
      {list.length > 1 ? (
        <div role="tablist" aria-label={t("insp.tabs")} className="ed-seg flex gap-0.5 rounded-lg p-0.5" data-testid="inspector-tabs">
          {list.map(({ id, label, icon: Icon }, i) => (
            <button
              key={id}
              ref={(el) => { refs.current[id] = el; }}
              id={`${uid}-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls={`${uid}-panel-${id}`}
              tabIndex={tab === id ? 0 : -1}
              data-tab={id}
              onClick={() => setTab(id)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn("inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary max-md:min-h-11 [@media(pointer:coarse)]:min-h-11", tab === id ? "bg-card text-foreground shadow-[var(--ed-shadow-1)] ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {t(label)}
            </button>
          ))}
        </div>
      ) : null}
      <div role="tabpanel" id={`${uid}-panel-${tab}`} aria-labelledby={`${uid}-tab-${tab}`} tabIndex={-1} className="flex flex-col gap-4 outline-none ed-fade-fast">{panels[tab]}</div>
    </div>
  );
}
