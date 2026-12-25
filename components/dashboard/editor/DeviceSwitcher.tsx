"use client";

import { Monitor, Smartphone, Tablet } from "lucide-react";
import { t, type StringId } from "@/lib/editor/strings";
import { DEVICE_WIDTH, EDITOR_DEVICES, type EditorDevice } from "@/lib/editor/devices";
import type { ShortcutAction } from "@/lib/editor/shortcuts";
import { useEditorStore } from "@/stores/editorStore";
import { ToolbarButton } from "./ui";

const META: Record<EditorDevice, { label: StringId; icon: typeof Monitor; action: ShortcutAction }> = {
  desktop: { label: "shell.device.desktop", icon: Monitor, action: "desktop" },
  tablet: { label: "shell.device.tablet", icon: Tablet, action: "tablet" },
  mobile: { label: "shell.device.mobile", icon: Smartphone, action: "phone" },
};

// Device ids are desktop | tablet | mobile (UI label "Phone"); preview widths 1280 / 768 / 390 (17.17 section 2.4).
export function DeviceSwitcher() {
  const device = useEditorStore((s) => s.device);
  const setDevice = useEditorStore((s) => s.setDevice);
  return (
    <div role="group" data-testid="device-switcher" aria-label={t("shell.devices")} className="ed-seg flex items-center gap-0.5 rounded-[10px] p-0.5">
      {EDITOR_DEVICES.map((d) => {
        const Icon = META[d].icon;
        return (
          <ToolbarButton
            key={d}
            label={`${t(META[d].label)} (${DEVICE_WIDTH[d]}px)`}
            action={META[d].action}
            pressed={device === d}
            onClick={() => setDevice(d)}
            data-device={d}
            className="h-8 rounded-lg px-2.5"
            icon={<Icon className="size-4" aria-hidden="true" />}
          />
        );
      })}
    </div>
  );
}
