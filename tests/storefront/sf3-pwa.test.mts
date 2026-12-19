// SF3 PWA: the service worker is an offline FALLBACK only (never a cache of pages / API / personal data), registered in production only,
// and the offline page needs no inline style or script (CSP). Run: npx tsx tests/storefront/sf3-pwa.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");

describe("service worker", () => {
  const sw = read("public/sw.js");
  it("only handles GET navigations and falls back to the cached offline page", () => {
    assert.match(sw, /req\.mode !== "navigate" \|\| req\.method !== "GET"\) return/);
    assert.match(sw, /fetch\(req\)\.catch/);
    assert.match(sw, /OFFLINE_URL/);
  });
  it("never stores pages, API responses or anything personal: the only cache writes are the two static offline assets", () => {
    assert.equal((sw.match(/cache\.put\(|\.put\(/g) ?? []).length, 0, "no runtime cache.put");
    assert.equal((sw.match(/addAll/g) ?? []).length, 1);
    assert.ok(sw.includes('const OFFLINE_URL = "/offline.html"'));
    assert.ok(sw.includes('const ASSETS = [OFFLINE_URL, "/offline.css"]'));
    const code = sw.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(code, /localStorage|indexedDB|cookie|Authorization|\/api\//i);
  });
  it("old caches are removed on activate and clients are claimed", () => {
    assert.match(sw, /caches\.delete/);
    assert.match(sw, /clients\.claim\(\)/);
    assert.match(sw, /skipWaiting\(\)/);
  });
  it("registration is production only and failure is silent", () => {
    const reg = read("components/storefront/layout/PwaClient.tsx");
    assert.match(reg, /process\.env\.NODE_ENV !== "production"/);
    assert.match(reg, /\.catch\(\(\) => undefined\)/);
    assert.match(read("components/storefront/layout/ClientLayoutWrapper.tsx"), /<ServiceWorkerRegister \/>/);
  });
});

describe("offline page", () => {
  const html = read("public/offline.html");
  it("is static: no inline style or script, external stylesheet only, a plain link back", () => {
    assert.doesNotMatch(html, /<script|<style|style=|onclick=/i);
    assert.match(html, /href="\/offline\.css"/);
    assert.match(html, /<a class="btn" href="\/">Try again<\/a>/);
    assert.match(html, /lang="en"/);
    assert.match(html, /<h1>You are offline<\/h1>/);
  });
  it("css supports dark mode, focus and 44 px+ targets", () => {
    const css = read("public/offline.css");
    assert.match(css, /prefers-color-scheme: dark/);
    assert.match(css, /focus-visible/);
    assert.match(css, /min-height: 48px/);
  });
});

describe("install prompt", () => {
  it("renders nothing until the browser offers installation, and never auto-prompts", () => {
    const src = read("components/storefront/layout/PwaClient.tsx");
    assert.match(src, /if \(!available\) return null/);
    assert.match(src, /e\.preventDefault\(\)/);
    assert.equal((src.match(/\.prompt\(\)/g) ?? []).length, 1, "prompt() only inside the click handler");
  });
});
