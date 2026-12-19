// F-3031 regression: impersonation is rejected for the AI documents and chat-logs routes, as it already is for the
// AI keys/settings routes. Checks that every route using guardAiRoute gets the rejection through the shared guard.
// Run: npx tsx tests/ai-rag/fr-f3031-ai-impersonation.test.mts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const guard = readFileSync("lib/rag/route-guard.ts", "utf8");
const block = guard.slice(guard.indexOf("export async function guardAiRoute"), guard.indexOf("export async function guardAiPage"));
check("guardAiRoute reads the impersonation flag", block.includes("isImpersonation"));
check("guardAiRoute returns 403 impersonation_blocked before ok", /isImpersonation[\s\S]*?status: 403[\s\S]*?return \{ ok: true/.test(block) && block.includes("impersonation_blocked"));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name === "route.ts") out.push(p);
  }
  return out;
}
const aiRoutes = walk("app/api/dashboard/ai/documents").concat(walk("app/api/dashboard/ai/chat-logs"));
const unguarded = aiRoutes.filter((f) => !readFileSync(f, "utf8").includes("guardAiRoute("));
check(`all ${aiRoutes.length} documents and chat-logs routes use guardAiRoute`, aiRoutes.length > 0 && unguarded.length === 0);

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-3031 checks passed");
