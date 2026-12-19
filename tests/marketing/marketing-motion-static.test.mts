// Static guard for marketing motion/CLS rules (no server). Run: npx tsx tests/marketing/marketing-motion-static.test.mts
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const files: string[] = [];
const walk = (d: string) => {
  for (const n of readdirSync(d)) {
    const f = path.join(d, n);
    if (statSync(f).isDirectory()) walk(f);
    else if (/\.(tsx|ts)$/.test(n)) files.push(f);
  }
};
walk(path.join(root, "components/marketing"));
walk(path.join(root, "app/(marketing)"));
const fails: string[] = [];
// Grandfathered JS-initial-hidden usages owned by other agents; remove entries as they migrate to <Reveal>/CSS (see docs/MARKETING-AUDIT-motion-cls.md).
const KNOWN = ["SignupWizard.tsx"]; // step transition only; AnimatePresence initial={false} keeps first paint visible
for (const f of files) {
  const rel = path.relative(root, f);
  const src = readFileSync(f, "utf8");
  const lines = src.split("\n");
  lines.forEach((l, i) => {
    const at = `${rel}:${i + 1}`;
    if (/\btransition-all\b/.test(l)) fails.push(`${at} transition-all (list explicit non-layout properties)`);
    if (/\b(min-h|h)-screen\b|100vh/.test(l)) fails.push(`${at} 100vh/h-screen (use svh/dvh)`);
    if (/\btransition-\[[^\]]*\b(width|height|top|left|margin|padding)\b/.test(l)) fails.push(`${at} transition on a layout property`);
    if (/\binitial=\{\s*\{[^}]*opacity:\s*0/.test(l) && !KNOWN.some((k) => rel.endsWith(k))) fails.push(`${at} JS initial opacity 0 (invisible before hydration); use <Reveal>`);
    if (/(^|[\s"'`])opacity-0\b/.test(l) && !/(\?|group-hover|hover:|focus|peer-|data-\[|aria-|motion-safe|disabled|transition|\bsr-only|animate|const hide)/.test(l) && !/\bopacity-0\b.*\b(group|peer)\b/.test(l)) {
      fails.push(`${at} bare opacity-0 initial state (needs no-JS fallback) -> ${l.trim().slice(0, 80)}`);
    }
  });
}
const motion = readFileSync(path.join(root, "components/marketing/motion.tsx"), "utf8");
if (/initial=\{reduce \? false : hidden/.test(motion)) fails.push("motion.tsx Reveal regressed to JS initial hidden state");
const tpl = readFileSync(path.join(root, "app/(marketing)/template.tsx"), "utf8");
if (/motion\.|framer-motion|use client/.test(tpl)) fails.push("template.tsx must stay a CSS-only server template");
if (fails.length) { console.error(fails.join("\n")); process.exit(1); }
console.log(`marketing motion static ok (${files.length} files)`);
