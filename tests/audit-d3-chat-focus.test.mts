import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// D-009: opening the chat widget must move focus into the panel (it sits BEFORE the launcher in DOM order, so a keyboard user who opens it
// from the launcher and presses Tab was sent to the top of the page instead of into the chat).
const src = readFileSync("components/storefront/chatbot/ChatWidget.tsx", "utf8");
assert.match(src, /const panelRef = useRef<HTMLDivElement>\(null\)/, "panel ref");
assert.match(src, /if \(open && !wasOpen\.current\) panelRef\.current\?\.focus\(\)/, "focus moves into the panel on open");
assert.match(src, /ref=\{panelRef\}\s+tabIndex=\{-1\}\s+role="dialog"/, "dialog is programmatically focusable");
assert.match(src, /if \(!open && wasOpen\.current\) fabRef\.current\?\.focus\(\)/, "focus still returns to the launcher on close");
console.log("audit-d3-chat-focus OK");
