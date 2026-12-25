// Module 17 M1 + M3 follow-up: VALIDATE the CHECK constraints that 20261213000200_module17_core and 20261215000200_custom_pages (PageConfig_pageKey_known, re-added with the custom:<id> regex) added NOT VALID.
// Each VALIDATE runs as its own statement (own implicit transaction), never inside the migration transaction. Idempotent.
//   npx tsx --env-file=.env.local scripts/module17/module17-validate-checks.mts
import { Pool, neonConfig } from "@neondatabase/serverless";
if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error("DIRECT_URL missing");
const pool = new Pool({ connectionString: url });
const targets: Array<[string, string]> = [
  ["PageConfig", "PageConfig_pageKey_known"],
  ["SectionContent", "SectionContent_style_size"],
  ["SectionContent", "SectionContent_deviceVisibility_size"],
];
for (const [table, name] of targets) {
  await pool.query(`ALTER TABLE "${table}" VALIDATE CONSTRAINT "${name}"`);
  const r = await pool.query(`SELECT convalidated FROM pg_constraint WHERE conname = $1 AND conrelid = $2::regclass`, [name, `"${table}"`]);
  console.log(`${name}: convalidated=${r.rows[0]?.convalidated}`);
}
await pool.end();
