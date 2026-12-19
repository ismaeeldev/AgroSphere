// D-16 regression: a horizontally scrolling table wrapper must be a positioned box. An `sr-only` (position:absolute) child of a
// table header otherwise escapes the wrapper's clipping and widens the whole document (seen on /settings/features at 390).
// Static scan. Run: npx tsx tests/superadmin/superadmin-d-scroll.test.mts
import fs from "node:fs";
import path from "node:path";

let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error("FAIL", m); } else console.log("ok  ", m); };
const walk = (d: string, out: string[] = []): string[] => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
};
// Tab strips / nav bars (no <table> inside) are exempt.
const EXEMPT = ["PlatformAuditView.tsx", "SettingsNav.tsx"];
let checked = 0;
for (const f of [...walk("components/platform"), ...walk("app/(platform)"), "components/shared/table-styles.ts"]) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    if (!l.includes("overflow-x-auto")) return;
    if (EXEMPT.some((x) => f.endsWith(x)) || l.includes('role="group"') || l.includes("<nav ")) return;
    checked++;
    ok(/\brelative\b/.test(l), `${f.split("\\").join("/")}:${i + 1} scroll wrapper is positioned`);
  });
}
ok(checked >= 8, `checked ${checked} table scroll wrappers`);
// D-20b: a <table className="sr-only"> keeps its caption/rows out of the 1px clip and widens the document; wrap it in an sr-only div instead.
for (const f of [...walk("components"), ...walk("app")]) { if (/<table[^>]*className="[^"]*sr-only/.test(fs.readFileSync(f, "utf8"))) ok(false, f.split("\\").join("/") + " has a table.sr-only (wrap it in div.sr-only)"); }
process.exit(failed ? 1 : 0);
