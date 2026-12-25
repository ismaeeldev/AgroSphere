// F-2726 regression: a long label table split across chunks must repeat its header, so a chunk that holds a dose
// also holds the crop/unit header that gives the dose its meaning.
// Run: npx tsx tests/ai-rag/fr-f2726-table-chunk.test.mts
import { chunkPages } from "../../lib/rag/chunking";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

const HEADER = "Crop | Dose | PHI";
const rows: string[] = [];
for (let i = 0; i < 300; i++) rows.push(`Crop variety ${i} | ${(i % 9) + 1}.5 L per ha | ${14 + (i % 7)} days`);
const table = [HEADER, ...rows].join("\n");

const chunks = chunkPages([{ page: 1, text: `Application table\n\n${table}` }], { strip: false });
const withDose = chunks.filter((c) => /per ha/.test(c.content));

check("table produces more than one chunk", chunks.length > 1);
check("every chunk that holds a dose also holds the table header", withDose.length > 0 && withDose.every((c) => c.content.includes(HEADER)));
check("every chunk stays within the 800-token cap", chunks.every((c) => c.tokenCount <= 800));
const allRowsKept = rows.every((r) => chunks.some((c) => c.content.includes(r)));
check("no table row is lost", allRowsKept);

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("F-2726 table chunk checks passed");
