// Module 14.4 drift guard: lib/csp.ts pins the sha256 of the CSS sonner injects at runtime (style-src can not use a
// nonce for it). If the sonner dependency changes that CSS, toasts would silently lose their styling under the
// enforced CSP. This script recomputes the hash from node_modules and fails on mismatch.
// Run: npx tsx scripts/checks/check-csp-sonner-hash.mts
import crypto from "node:crypto";
import fs from "node:fs";
import { SONNER_STYLE_HASH } from "../../lib/csp";

export function sonnerInjectedCssHash(distFile = "node_modules/sonner/dist/index.mjs"): string {
  const src = fs.readFileSync(distFile, "utf8");
  const marker = '__insertCSS("';
  const at = src.indexOf(marker);
  if (at < 0) throw new Error("sonner no longer calls __insertCSS with a string literal; re-derive the CSP hash");
  const start = at + marker.length - 1;
  let end = start + 1;
  while (end < src.length && !(src[end] === '"' && src[end - 1] !== "\\")) end++;
  const css = JSON.parse(src.slice(start, end + 1)) as string;
  return `'sha256-${crypto.createHash("sha256").update(css, "utf8").digest("base64")}'`;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("check-csp-sonner-hash.mts")) {
  const actual = sonnerInjectedCssHash();
  if (actual !== SONNER_STYLE_HASH) {
    console.error(`SONNER_STYLE_HASH in lib/csp.ts is stale. Expected ${actual}`);
    process.exit(1);
  }
  console.log("sonner CSP hash OK");
}
