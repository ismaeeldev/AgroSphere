import type { StringId } from "./strings";

// Module 17.2 / 17.16 section 4: the ONE keyboard map. The shortcuts dialog, the tooltips and the key handler all read this table.
// A combo is written lower-case with "+" ("mod" = Ctrl on Windows/Linux, Cmd on Mac). `scope` lets the same key mean different things in different
// places (Tab in the Outline vs. ArrowUp in the canvas); within one scope a combo may appear only once (tests/module17-editor/fr-m17-editor-shortcuts.test.mts).

export type ShortcutScope = "global" | "outline" | "canvas";
export type ShortcutGroup = "edit" | "move" | "view" | "publish";
export type ShortcutAction =
  | "undo" | "redo" | "save" | "publish" | "preview" | "copy" | "paste" | "duplicate" | "delete" | "parent" | "child"
  | "moveUp" | "moveDown" | "nextBlock" | "prevBlock" | "canvasUp" | "canvasDown" | "add" | "find"
  | "desktop" | "tablet" | "phone" | "fit" | "zoom100" | "leftPanel" | "rightPanel" | "help";

export interface Shortcut {
  action: ShortcutAction;
  label: StringId;
  group: ShortcutGroup;
  scope: ShortcutScope;
  combos: readonly string[];
  /** Still active while the user types in a text field (only the text-safe keys). */
  textSafe?: boolean;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { action: "undo", label: "sc.undo", group: "edit", scope: "global", combos: ["mod+z"], textSafe: true },
  { action: "redo", label: "sc.redo", group: "edit", scope: "global", combos: ["mod+shift+z", "ctrl+y"] },
  { action: "save", label: "sc.save", group: "publish", scope: "global", combos: ["mod+s"], textSafe: true },
  { action: "publish", label: "sc.publish", group: "publish", scope: "global", combos: ["mod+shift+p"] },
  { action: "preview", label: "sc.preview", group: "publish", scope: "global", combos: ["mod+shift+v"] },
  { action: "copy", label: "sc.copy", group: "edit", scope: "global", combos: ["mod+c"] },
  { action: "paste", label: "sc.paste", group: "edit", scope: "global", combos: ["mod+v"] },
  { action: "duplicate", label: "sc.duplicate", group: "edit", scope: "global", combos: ["mod+d"] },
  { action: "delete", label: "sc.delete", group: "edit", scope: "global", combos: ["delete", "backspace"] },
  { action: "parent", label: "sc.parent", group: "move", scope: "global", combos: ["escape"], textSafe: true },
  { action: "child", label: "sc.child", group: "move", scope: "global", combos: ["enter"] },
  { action: "moveUp", label: "sc.moveUp", group: "move", scope: "global", combos: ["alt+arrowup"] },
  { action: "moveDown", label: "sc.moveDown", group: "move", scope: "global", combos: ["alt+arrowdown"] },
  { action: "nextBlock", label: "sc.nextBlock", group: "move", scope: "outline", combos: ["tab"] },
  { action: "prevBlock", label: "sc.prevBlock", group: "move", scope: "outline", combos: ["shift+tab"] },
  { action: "canvasUp", label: "sc.canvasUp", group: "move", scope: "canvas", combos: ["arrowup"] },
  { action: "canvasDown", label: "sc.canvasDown", group: "move", scope: "canvas", combos: ["arrowdown"] },
  { action: "add", label: "sc.add", group: "edit", scope: "global", combos: ["a"] },
  { action: "find", label: "sc.find", group: "edit", scope: "global", combos: ["mod+f"] },
  { action: "desktop", label: "sc.desktop", group: "view", scope: "global", combos: ["alt+1"] },
  { action: "tablet", label: "sc.tablet", group: "view", scope: "global", combos: ["alt+2"] },
  { action: "phone", label: "sc.phone", group: "view", scope: "global", combos: ["alt+3"] },
  { action: "fit", label: "sc.fit", group: "view", scope: "global", combos: ["mod+0"] },
  { action: "zoom100", label: "sc.zoom100", group: "view", scope: "global", combos: ["mod+1"] },
  { action: "leftPanel", label: "sc.leftPanel", group: "view", scope: "global", combos: ["mod+\\"] },
  { action: "rightPanel", label: "sc.rightPanel", group: "view", scope: "global", combos: ["mod+shift+\\"] },
  { action: "help", label: "sc.help", group: "view", scope: "global", combos: ["?"] },
];

/** The browser keys the editor must never take over (17.16 section 4). */
export const RESERVED_COMBOS: readonly string[] = ["mod+r", "mod+w", "mod+t"];

export const SHORTCUT_GROUP_LABEL: Record<ShortcutGroup, StringId> = {
  edit: "sc.group.edit",
  move: "sc.group.move",
  view: "sc.group.view",
  publish: "sc.group.publish",
};

/** Normalise a keyboard event to the table's combo notation. `isMac` decides what "mod" means. */
export function comboFromEvent(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "code">, isMac: boolean): string {
  // Browser autofill and some IME / extension events dispatch a keydown WITHOUT a key: never throw from a global key handler (bug hunt 1, K-01).
  if (typeof e.key !== "string" || e.key === "") return "";
  let key = e.key.toLowerCase();
  if (key === " ") key = "space";
  if (key === "esc") key = "escape";
  // Alt+digit / Alt+letter produce symbols on some layouts: fall back to the physical key.
  if (e.altKey && /^(Digit|Key)/.test(e.code)) key = e.code.replace(/^(Digit|Key)/, "").toLowerCase();
  // Shift+/ produces "?" (key already "?"): keep the character and drop the shift flag so "?" matches.
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push("mod");
  if (!isMac && e.metaKey) parts.push("meta");
  if (isMac && e.ctrlKey) parts.push("ctrl");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey && key !== "?") parts.push("shift");
  if (key === "|") key = "\\";
  parts.push(key);
  return parts.join("+");
}

/** The action for a normalised combo in the given scopes (the first scope wins), or null. */
export function matchShortcut(combo: string, scopes: readonly ShortcutScope[] = ["global"], isMac = false): Shortcut | null {
  // "ctrl+y" is the Windows redo only: on a Mac it would be a different key.
  for (const scope of scopes) {
    const hit = SHORTCUTS.find((s) => s.scope === scope && s.combos.some((c) => c === combo && !(isMac && c === "ctrl+y")));
    if (hit) return hit;
  }
  return null;
}

/** Human-readable key caps for one combo, e.g. ["Ctrl","Shift","Z"] / ["⌘","⇧","Z"]. */
export function comboKeys(combo: string, isMac: boolean): string[] {
  const names: Record<string, string> = isMac
    ? { mod: "⌘", shift: "⇧", alt: "⌥", ctrl: "⌃", arrowup: "↑", arrowdown: "↓", escape: "Esc", enter: "Enter", delete: "Del", backspace: "⌫", tab: "Tab" }
    : { mod: "Ctrl", shift: "Shift", alt: "Alt", ctrl: "Ctrl", arrowup: "↑", arrowdown: "↓", escape: "Esc", enter: "Enter", delete: "Del", backspace: "Backspace", tab: "Tab" };
  return combo.split("+").map((p) => names[p] ?? (p.length === 1 ? p.toUpperCase() : p));
}

/** The first combo of an action, for tooltips. */
export function primaryCombo(action: ShortcutAction): string {
  return SHORTCUTS.find((s) => s.action === action)!.combos[0];
}

/** Actions whose combo the browser also uses (mod+f find, mod+shift+p private window in Firefox, mod+shift+v paste-plain). The editor only takes them
 *  while focus is inside the editor shell and NOT in a text field; anywhere else (page body, address bar, dialogs) the browser keeps its own meaning. */
export const BROWSER_OVERLAP_ACTIONS: readonly ShortcutAction[] = ["find", "publish", "preview"];

/** True when this shortcut may be intercepted for this event target (17.16 section 4 note). */
export function mayIntercept(action: ShortcutAction, target: EventTarget | null): boolean {
  if (!BROWSER_OVERLAP_ACTIONS.includes(action)) return true;
  if (typeof HTMLElement === "undefined") return false;
  if (isTypingTarget(target)) return false;
  return target instanceof HTMLElement && !!target.closest('[data-testid="editor-shell"]');
}

/** True when the event target is a text field (only `textSafe` shortcuts stay active there). */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !["button", "checkbox", "radio", "range", "submit"].includes((el as HTMLInputElement).type));
}
