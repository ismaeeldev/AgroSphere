// T-06 (R-2): no provider key read from env, and no provider client built from an env key, outside the allowed files.
// Run: npx tsx tests/byok/static.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    if (["node_modules", ".next", "tests", "scripts", ".git"].includes(e)) continue;
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e) && !e.endsWith(".test.ts")) out.push(p);
  }
  return out;
}
const files = ["app", "lib", "components", "hooks", "context"].flatMap((d) => walk(path.join(root, d)));
const rel = (f: string) => path.relative(root, f).replace(/\\/g, "/");

describe("R-2: provider keys come only from lib/ai/keys.ts", () => {
  it("no file except keys.ts (and the env spec/health views) reads OPENAI/ANTHROPIC/KINDWISE keys from env", () => {
    const allowed = new Set(["lib/ai/keys.ts", "lib/deploy/env-spec.ts", "lib/platform-settings/env-health.ts"]);
    const offenders = files.filter((f) => !allowed.has(rel(f)) && /(OPENAI_API_KEY|ANTHROPIC_API_KEY|KINDWISE_API_KEY)/.test(readFileSync(f, "utf8"))).map(rel);
    assert.deepEqual(offenders, []);
  });
  it("provider clients are constructed only in the reviewed files and never with a baseURL (R-5)", () => {
    const allowed = new Set(["lib/ai/chat/llm.ts", "lib/rag/embeddings.ts", "lib/rag/query-rewrite-llm.ts", "lib/ai/byok/validate-key.ts", "lib/moderation/classify-content.ts"]);
    const ctor = /new\s+(OpenAI|Anthropic)\s*\(/;
    const offenders = files.filter((f) => ctor.test(readFileSync(f, "utf8")) && !allowed.has(rel(f))).map(rel);
    assert.deepEqual(offenders, []);
    for (const f of files) assert.ok(!/baseURL\s*:/.test(readFileSync(f, "utf8")) || !ctor.test(readFileSync(f, "utf8")), `${rel(f)} sets a baseURL on a provider client`);
  });
  it("every provider client in the reviewed files takes its key from the resolver, the submitted key, or the platform moderation key", () => {
    const bad: string[] = [];
    for (const f of ["lib/ai/chat/llm.ts", "lib/rag/embeddings.ts", "lib/rag/query-rewrite-llm.ts"]) {
      const s = readFileSync(path.join(root, f), "utf8");
      if (!/getProviderKey\(/.test(s)) bad.push(f);
      if (/apiKey:\s*process\.env/.test(s)) bad.push(f);
    }
    assert.deepEqual(bad, []);
  });
  it("kindwise takes its key from the resolver", () => {
    const s = readFileSync(path.join(root, "lib/diagnosis/kindwise.ts"), "utf8");
    assert.ok(/getProviderKey\("kindwise"\)/.test(s) && !/process\.env/.test(s));
  });
});

describe("secrets never reach a client bundle or HTML", () => {
  it("no client component imports the key crypto or the resolver", () => {
    const offenders = files.filter((f) => /^\s*["']use client["']/m.test(readFileSync(f, "utf8")) && /lib\/ai\/(keys|byok\/key-crypto|byok\/key-service|byok\/context)/.test(readFileSync(f, "utf8"))).map(rel);
    assert.deepEqual(offenders, []);
  });
  it("no source logs a key variable", () => {
    const offenders = files.filter((f) => /console\.(log|info|warn|error)\([^)]*\b(apiKey|plaintext|decryptedKey)\b/.test(readFileSync(f, "utf8"))).map(rel);
    assert.deepEqual(offenders, []);
  });
});
