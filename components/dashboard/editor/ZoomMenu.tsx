"use client";

import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FOCUS_RING } from "@/components/dashboard/settings/cms-client";
import { t, type StringId } from "@/lib/editor/strings";
import { useEditorStore, type Zoom } from "@/stores/editorStore";
import { ShortcutHint } from "./ui";

// UI polish 2: the zoom menu next to the Fit toggle: Fit / 100% / 75% / 50% with the existing Ctrl+0 / Ctrl+1 shortcut hints (the shortcuts themselves are unchanged).
const ITEMS: { z: Zoom; label: StringId; action?: "fit" | "zoom100" }[] = [
  { z: "fit", label: "shell.fit", action: "fit" },
  { z: "100", label: "shell.zoom100", action: "zoom100" },
  { z: "75", label: "shell.zoom75" },
  { z: "50", label: "shell.zoom50" },
];

export function ZoomMenu() {
  const zoom = useEditorStore((s) => s.zoom);
  const setPanels = useEditorStore((s) => s.setPanels);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className={`${FOCUS_RING} h-9 w-6`} aria-label={t("shell.zoomMenu")} data-testid="editor-zoom-menu" />}>
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        {ITEMS.map((it) => (
          <DropdownMenuItem key={it.z} onClick={() => setPanels({ zoom: it.z })} aria-current={zoom === it.z ? "true" : undefined} data-zoom={it.z}>
            <Check className={zoom === it.z ? "size-4" : "size-4 opacity-0"} aria-hidden="true" />
            <span className="flex-1">{t(it.label)}</span>
            {it.action ? <ShortcutHint action={it.action} /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
