// Module 17.2 / 17.16 section 7: static check that no editor file animates anything except transform and opacity, and that every motion rule
// has a reduced-motion twin. Scans components/dashboard/editor, app/(editor), lib/editor (tsx, ts, css) and the new editor store.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|css)$/.test(name)) out.push(p);
  }
  return out;
}
const files = ["components/dashboard/editor", "app/(editor)", "lib/editor"].flatMap((d) => walk(join(ROOT, d)));
const rel = (f: string) => f.slice(ROOT.length);

test("the scan sees the editor files", () => {
  assert.ok(files.length >= 25, `only ${files.length} files`);
  assert.ok(files.some((f) => f.endsWith("tokens.css")));
});

test("no transition-all / colour / shadow / size / position transitions in editor TSX", () => {
  const bad: string[] = [];
  for (const f of files.filter((x) => /\.(tsx|ts)$/.test(x))) {
    readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
      if (/\btransition-(all|colors|shadow|\[)/.test(line) || /\btransition-(width|height|top|left|right|bottom|margin|padding|size)/.test(line) || /\banimate-(?!in\b|out\b|spin\b|pulse\b|none\b)/.test(line)) bad.push(`${rel(f)}:${i + 1}: ${line.trim()}`);
      // any transition-opacity / transition-transform utility must be paired with motion-reduce handling on the same line
      if (/\btransition-(opacity|transform)\b/.test(line) && !/motion-reduce:/.test(line)) bad.push(`${rel(f)}:${i + 1}: unpaired transition: ${line.trim()}`);
      if (/\banimate-(spin|pulse|in)\b/.test(line) && !/motion-(reduce|safe):/.test(line)) bad.push(`${rel(f)}:${i + 1}: unpaired animation: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});

test("CSS in lib/editor: transitions and animations touch only transform / opacity, and a reduced-motion block exists", () => {
  const css = files.filter((f) => f.endsWith(".css"));
  assert.ok(css.length >= 1);
  for (const f of css) {
    const text = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(text, /prefers-reduced-motion:\s*reduce/, `${rel(f)} needs a reduced-motion block`);
    for (const m of text.matchAll(/transition(?:-property)?\s*:\s*([^;]+);/g)) {
      const props = m[1].split(",").map((p) => p.trim().split(/\s+/)[0]).filter((p) => p !== "none");
      for (const p of props) assert.ok(p === "opacity" || p === "transform", `${rel(f)}: transition on ${p}`);
    }
    // keyframes: only opacity / transform declarations inside
    for (const k of text.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      for (const decl of k[1].matchAll(/([a-z-]+)\s*:/g)) assert.ok(["opacity", "transform"].includes(decl[1]), `${rel(f)}: keyframe animates ${decl[1]}`);
    }
    assert.ok(!/will-change\s*:/.test(text), "will-change is only for the drag ghost while dragging");
    assert.ok(!/<style/.test(text));
  }
});

test("no inline <style> and no height/width/top/left animation properties in editor TSX", () => {
  for (const f of files.filter((x) => x.endsWith(".tsx"))) {
    const text = readFileSync(f, "utf8");
    // The ONE allowed <style> is the tenant theme override the dashboard layout also emits (CSS variables only, nonce-d).
    assert.ok(!/<style(?![^>]*id="dashboard-theme-override")[\s>]/.test(text), `${rel(f)} has an inline <style>`);
    assert.ok(!/transitionProperty\s*:\s*["'`](?!opacity|transform)/.test(text), rel(f));
  }
});
