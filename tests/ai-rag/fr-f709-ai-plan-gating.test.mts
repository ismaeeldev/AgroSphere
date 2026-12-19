// F-709 regression matrix: every AI surface is gated server-side on the Business plan (never the UI alone).
//  - every file under app/api/dashboard/ai/** must call one of the known guards, and every guard must pass "business";
//  - the public chat gate is a truth table over (status, plan, deleted, toggle);
//  - /api/diagnose re-checks the plan itself.
// A NEW AI route without a guard, or a guard that drops the plan argument, fails this test.
// Run: npx tsx tests/ai-rag/fr-f709-ai-plan-gating.test.mts
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isChatbotLive } from "../../lib/ai/chat/gate";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith("route.ts") ? [p] : [];
  });
}

const GUARDS = ["guardAiRoute", "guardDiagnosisRoute", "guardChatSettingsRoute", "guardAiByokRoute"];
const routes = walk("app/api/dashboard/ai");
check("found the AI dashboard routes", routes.length >= 10);
for (const r of routes) {
  const src = readFileSync(r, "utf8");
  check(`${r.replace(/\\/g, "/")} calls a plan-gated guard`, GUARDS.some((g) => new RegExp(`${g}\\(`).test(src)));
}

for (const [file, fn] of [
  ["lib/rag/route-guard.ts", "guardAiRoute"],
  ["lib/diagnosis/dashboard.ts", "guardDiagnosisRoute"],
  ["lib/ai/chat/dashboard-guard.ts", "guardChatSettingsRoute"],
  ["lib/ai/byok/route-guard.ts", "guardAiByokRoute"],
] as const) {
  const src = readFileSync(file, "utf8");
  check(`${fn} requires the business plan`, /guardDashboardRoute\([\s\S]{0,300}"business"/.test(src.slice(src.indexOf(`function ${fn}`))));
}

const base = { status: "active", plan: "business", chatbotEnabled: true, isDeleted: false } as const;
check("business + active + enabled -> live", isChatbotLive({ ...base }));
check("startup -> not live", !isChatbotLive({ ...base, plan: "startup" }));
check("standard -> not live", !isChatbotLive({ ...base, plan: "standard" }));
check("suspended -> not live", !isChatbotLive({ ...base, status: "suspended" }));
check("pending -> not live", !isChatbotLive({ ...base, status: "pending" }));
check("soft-deleted -> not live", !isChatbotLive({ ...base, isDeleted: true }));
check("toggle off -> not live", !isChatbotLive({ ...base, chatbotEnabled: false }));

const chatCtx = readFileSync("lib/ai/chat/route-context.ts", "utf8");
check("/api/chat resolves the tenant through the same gate", /isChatbotLive\(tenant\)/.test(chatCtx));
const diag = readFileSync("app/api/diagnose/route.ts", "utf8");
check("/api/diagnose refuses non-business tenants with 403", /tenant\.plan !== "business"/.test(diag) && /403, "feature_unavailable"/.test(diag));
check("/api/diagnose also requires an active, non-deleted store", /resolveCustomerApiTenant\(req\)/.test(diag));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
