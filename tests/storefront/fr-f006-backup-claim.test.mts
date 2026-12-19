// F-006 regression: marketing copy must not promise continuous backup (the system takes a regular logical dump).
// Run: npx tsx tests/storefront/fr-f006-backup-claim.test.mts
import { readFileSync } from "node:fs";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const seed = readFileSync("prisma/seed/marketing-content.ts", "utf8");
check("seed no longer claims continuous backup", !/backed up continuously/i.test(seed));
check("seed states backups are regular, not continuous", /backed up regularly/.test(seed) && /do not promise continuous/i.test(seed));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
