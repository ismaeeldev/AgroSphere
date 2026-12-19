// Module 17 E1: copy for the dashboard sidebar "Live Editor" entry (the one string table for it). Sentence case, no exclamation marks.
export const NAV_STRINGS = {
  "nav.liveEditor.tooltip": "Edit your storefront visually",
  "nav.liveEditor.new": "New",
  "nav.liveEditor.newSr": "(new)",
} as const;
export type NavStringId = keyof typeof NAV_STRINGS;
export const navT = (id: NavStringId): string => NAV_STRINGS[id];
