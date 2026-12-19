"use client";

import { ResponsivePanel } from "./ResponsivePanel";
import { StylePanel } from "./StylePanel";

/** 17.7 + 17.8 inspector sections for the selected block. Mounted by Inspector.tsx: the Style tab shows the style panel, the Device tab the responsive one. */
export function StyleInspector({ sectionKey, part = "style" }: { sectionKey: string; part?: "style" | "device" }) {
  return part === "device" ? <ResponsivePanel sectionKey={sectionKey} /> : <StylePanel sectionKey={sectionKey} />;
}
