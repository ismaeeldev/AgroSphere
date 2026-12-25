// F-2722 regression: the streaming chat log is not a live region (so tokens are not re-announced), and the finished
// reply is announced once through a separate polite status line that is empty while the assistant is busy.
// Run: npx tsx tests/ai-rag/fr-f2722-chat-live-region.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const src = readFileSync("components/storefront/chatbot/ChatPanel.tsx", "utf8");
const log = src.slice(src.indexOf('role="log"') - 40, src.indexOf('role="log"') + 200);
check("message log is aria-live off while streaming", /role="log"\s+aria-live="off"/.test(log));
check("message log no longer polite", !/role="log"\s+aria-live="polite"/.test(src));
check("status line announces the last assistant reply only when idle", /role="status" aria-live="polite"[\s\S]*?\{busy \? "" : /.test(src));

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-2722 checks passed");
