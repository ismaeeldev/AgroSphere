// 17.10 step 10.5 (static half): every storefront POST/PUT/PATCH/DELETE route handler is covered by the ONE shared editor-mutation guard.
// Coverage = the file wraps in withCsrfCheck (which calls assertNotEditorMutation first) OR calls assertNotEditorMutation itself OR is a pure
// re-export of a covered route. Stripe/other webhooks are EXCLUDED on purpose (server-to-server, outside the proxy matcher, never carry the
// editor cookie or an iframe fetch-dest; they must keep working) and the test pins that they do not use the guard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const rd = (p: string) => readFileSync(join(ROOT, p), "utf8");
const walk = (dir: string, out: string[] = []): string[] => {
  if (!existsSync(join(ROOT, dir))) return out;
  for (const n of readdirSync(join(ROOT, dir))) { const rel = `${dir}/${n}`; if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out); else if (/^route\.ts$/.test(n)) out.push(rel); }
  return out;
};
// Storefront-facing API trees. Dashboard / platform / super-admin / marketing (get-started) are staff or marketing surfaces, not the storefront canvas.
const SCAN = ["app/api/storefront", "app/api/customer", "app/api/contact", "app/api/auth", "app/api/chat", "app/api/diagnose", "app/(storefront)"];
// next-auth's own catch-all handler (dashboard staff sign-in plumbing, exports `handlers`): not a storefront mutation route written by us.
const EXCLUDED = new Set(["app/api/auth/[...nextauth]/route.ts"]);
const MUTATING = /export\s+(?:async\s+function|const)\s+(POST|PUT|PATCH|DELETE)\b|export\s*\{[^}]*\b(POST|PUT|PATCH|DELETE)\b[^}]*\}\s*from/;

function covered(rel: string, depth = 0): boolean {
  const src = rd(rel);
  if (/\bwithCsrfCheck\(/.test(src) || /\bassertNotEditorMutation\(/.test(src)) return true;
  const re = /export\s*\{[^}]*\}\s*from\s*"@\/([^"]+)"/.exec(src);
  if (re && depth < 3) return covered(re[1] + ".ts", depth + 1);
  return false;
}

test("withCsrfCheck runs assertNotEditorMutation before origin/guard/handler work", () => {
  const src = rd("lib/csrf.ts");
  assert.ok(src.includes('from "@/lib/cms/editor-guard"'));
  const guard = src.indexOf("assertNotEditorMutation(req)");
  assert.ok(guard > 0 && guard < src.indexOf("return handler(req, ...args)") && guard < src.indexOf("verifyOriginMatchesTenant(req, subdomain)"));
});
test("every storefront mutating route handler is covered by the shared editor guard", () => {
  const files = SCAN.flatMap((d) => walk(d)).filter((f) => !EXCLUDED.has(f) && MUTATING.test(rd(f)));
  assert.ok(files.length >= 35, `expected the known storefront mutating routes, found ${files.length}`);
  const unguarded = files.filter((f) => !covered(f));
  assert.deepEqual(unguarded, [], `storefront mutating route(s) without the editor guard: ${unguarded.join(", ")}. Wrap in withCsrfCheck or call assertNotEditorMutation(req)`);
});
test("webhooks are excluded and do not use the editor guard", () => {
  for (const f of walk("app/api/webhooks")) { const s = rd(f); assert.ok(!/assertNotEditorMutation|isEditorCanvasRequest/.test(s), `${f} must stay unguarded (server-to-server)`); }
  assert.ok(!/assertNotEditorMutation/.test(rd("lib/stripe/webhook.ts")));
});
