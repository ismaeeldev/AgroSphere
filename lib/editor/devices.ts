// Module 17.2: device ids are canonical (17.17 section 2.4): desktop | tablet | mobile, UI label "Phone", preview widths 1280 / 768 / 390.
export const EDITOR_DEVICES = ["desktop", "tablet", "mobile"] as const;
export type EditorDevice = (typeof EDITOR_DEVICES)[number];
export const DEVICE_WIDTH: Record<EditorDevice, number> = { desktop: 1280, tablet: 768, mobile: 390 };
export const isEditorDevice = (v: unknown): v is EditorDevice => typeof v === "string" && (EDITOR_DEVICES as readonly string[]).includes(v);
