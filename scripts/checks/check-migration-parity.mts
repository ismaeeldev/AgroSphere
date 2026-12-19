// Module 15.5 - schema <-> migrations <-> live DB parity. READ-ONLY.
//   npx tsx scripts/checks/check-migration-parity.mts            static only (schema.prisma vs concatenated migration SQL)
//   npx tsx --env-file=.env.local scripts/checks/check-migration-parity.mts --live   also compares information_schema/pg_indexes
//                                                          (Neon websocket Pool, SELECTs only; skipped with a note when no URL)
// Compares tables, columns and plain-column indexes (by column list, so Prisma's generated index names do not matter).
// Expression/partial indexes in SQL are counted as "sql-only extras" (allowed: Prisma cannot express them). Exit 1 on drift.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
const schema = fs.readFileSync(path.join(root, "prisma", "schema.prisma"), "utf8");
const migDir = path.join(root, "prisma", "migrations");

type Idx = { cols: string[]; unique: boolean };
type Tbl = { cols: Set<string>; idx: Idx[] };

// ---------- schema.prisma ----------
const modelBodies = new Map<string, string>();
for (const m of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) modelBodies.set(m[1], m[2]);
const tableOf = new Map<string, string>();
for (const [name, body] of modelBodies) tableOf.set(name, body.match(/@@map\("([^"]+)"\)/)?.[1] ?? name);
const sTables = new Map<string, Tbl>();
for (const [name, body] of modelBodies) {
  const cols = new Set<string>();
  const idx: Idx[] = [];
  const colName = new Map<string, string>();
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line || line.startsWith("@@")) continue;
    const f = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
    if (!f) continue;
    const [, fname, ftype, list, , rest] = f;
    if (modelBodies.has(ftype)) continue; // relation field
    const col = rest.match(/@map\("([^"]+)"\)/)?.[1] ?? fname;
    colName.set(fname, col);
    cols.add(col);
    if (!list && /@(unique|id)\b/.test(rest)) idx.push({ cols: [col], unique: true });
  }
  const map = (s: string) => s.split(",").map((x) => x.trim().replace(/\(.*\)$/, "")).filter(Boolean).map((x) => colName.get(x) ?? x);
  for (const m of body.replace(/\/\/.*$/gm, "").matchAll(/@@(index|unique|id)\(\s*(?:fields:\s*)?\[([^\]]+)\]/g)) idx.push({ cols: map(m[2]), unique: m[1] !== "index" });
  sTables.set(tableOf.get(name)!, { cols, idx });
}

// ---------- migrations ----------
const names = fs.readdirSync(migDir).filter((d) => fs.existsSync(path.join(migDir, d, "migration.sql"))).sort();
const sql = names.map((n) => fs.readFileSync(path.join(migDir, n, "migration.sql"), "utf8")).join("\n").replace(/--[^\n]*/g, "");
const mTables = new Map<string, Tbl>();
const q = (s: string) => s.replace(/"/g, "").replace(/^public\./, "");
const get = (t: string) => {
  t = q(t);
  if (!mTables.has(t)) mTables.set(t, { cols: new Set(), idx: [] });
  return mTables.get(t)!;
};
const splitCols = (s: string) => s.split(",").map((x) => q(x.trim()));
let sqlExtras = 0;
for (const stmt of sql.split(/;[ \t]*\r?\n/)) {
  const s = stmt.trim().replace(/;$/, "");
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^CREATE TABLE (?:IF NOT EXISTS )?("?[\w.]+"?)\s*\(([\s\S]*)\)\s*$/i))) {
    const t = get(m[1]);
    let depth = 0;
    let cur = "";
    const parts: string[] = [];
    for (const ch of m[2]) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
    }
    parts.push(cur);
    for (const p of parts) {
      const tp = p.trim();
      const pk = tp.match(/PRIMARY KEY\s*\(([^)]+)\)/i);
      if (pk) t.idx.push({ cols: splitCols(pk[1]), unique: true });
      if (/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK)/i.test(tp)) continue;
      const c = tp.match(/^"(\w+)"\s+\S/);
      if (c) t.cols.add(c[1]);
    }
  } else if ((m = s.match(/^ALTER TABLE (?:IF EXISTS )?"?([\w.]+)"?\s+RENAME TO "?(\w+)"?$/i))) {
    mTables.set(m[2], get(m[1]));
    mTables.delete(q(m[1]));
  } else if ((m = s.match(/^ALTER TABLE (?:ONLY )?(?:IF EXISTS )?("?[\w.]+"?)\s+([\s\S]*)$/i))) {
    const t = get(m[1]);
    const rest = m[2];
    for (const a of rest.matchAll(/ADD COLUMN\s+(?:IF NOT EXISTS\s+)?"(\w+)"/gi)) t.cols.add(a[1]);
    for (const a of rest.matchAll(/DROP COLUMN\s+(?:IF EXISTS\s+)?"(\w+)"/gi)) t.cols.delete(a[1]);
    for (const a of rest.matchAll(/RENAME COLUMN "(\w+)" TO "(\w+)"/gi)) { t.cols.delete(a[1]); t.cols.add(a[2]); }
    const pk = rest.match(/ADD (?:CONSTRAINT "?\w+"? )?PRIMARY KEY\s*\(([^)]+)\)/i);
    if (pk) t.idx.push({ cols: splitCols(pk[1]), unique: true });
    const uq = rest.match(/ADD CONSTRAINT "?\w+"? UNIQUE\s*\(([^)]+)\)/i);
    if (uq) t.idx.push({ cols: splitCols(uq[1]), unique: true });
  } else if ((m = s.match(/^DROP TABLE (?:IF EXISTS )?("?[\w.]+"?)/i))) {
    mTables.delete(q(m[1]));
  } else if ((m = s.match(/^CREATE (UNIQUE )?INDEX (?:CONCURRENTLY )?(?:IF NOT EXISTS )?"?(\w+)"?\s+ON\s+("?[\w.]+"?)\s*(?:USING \w+\s*)?\(([\s\S]*?)\)\s*(WHERE[\s\S]*)?$/i))) {
    const cols = m[4].split(",").map((x) => x.trim());
    const plain = cols.every((c) => /^"\w+"(\s+(ASC|DESC))?$/i.test(c)) && !m[5];
    if (plain) get(m[3]).idx.push({ cols: cols.map((c) => c.match(/"(\w+)"/)![1]), unique: !!m[1] });
    else sqlExtras++;
  } else if (/^DROP INDEX/i.test(s)) {
    sqlExtras++;
  }
}

// ---------- compare ----------
const key = (i: Idx) => `${i.unique ? "U" : "I"}(${i.cols.join(",")})`;
const problems: string[] = [];
const IGNORE = new Set(["_prisma_migrations"]);
// Columns that exist in SQL/live by design but cannot be declared in schema.prisma (pgvector `vector` type; SRS 0.7).
const PRISMA_INEXPRESSIBLE = new Set(["DocumentChunk.embedding"]);
function diff(label: string, a: Map<string, Tbl>, b: Map<string, Tbl>, aName: string, bName: string, checkIdx: boolean) {
  for (const [t, av] of a) {
    if (IGNORE.has(t)) continue;
    const bv = b.get(t);
    if (!bv) { problems.push(`${label}: table ${t} in ${aName} but not ${bName}`); continue; }
    for (const c of av.cols) if (!bv.cols.has(c) && !PRISMA_INEXPRESSIBLE.has(`${t}.${c}`)) problems.push(`${label}: ${t}.${c} in ${aName} but not ${bName}`);
    if (checkIdx) {
      const bk = new Set(bv.idx.map(key));
      for (const i of av.idx) {
        const looseOk = !i.unique && bv.idx.some((x) => x.cols.join() === i.cols.join());
        if (!bk.has(key(i)) && !looseOk) problems.push(`${label}: index ${t} ${key(i)} in ${aName} but not ${bName}`);
      }
    }
  }
}
diff("schema->migrations", sTables, mTables, "schema.prisma", "migrations", true);
diff("migrations->schema", mTables, sTables, "migrations", "schema.prisma", false);
console.log(`static: ${sTables.size} schema tables, ${mTables.size} migration tables, ${names.length} migrations, ${sqlExtras} sql-only extras (expression/partial/dropped indexes, allowed)`);

// ---------- live ----------
if (process.argv.includes("--live")) {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) console.log("live: SKIPPED (no DIRECT_URL/DATABASE_URL)");
  else {
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    if (typeof WebSocket !== "undefined") neonConfig.webSocketConstructor = WebSocket;
    const pool = new Pool({ connectionString: url });
    try {
      const cols = await pool.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public'");
      const idxs = await pool.query("SELECT tablename, indexdef FROM pg_indexes WHERE schemaname='public'");
      const lTables = new Map<string, Tbl>();
      for (const r of cols.rows) {
        if (!lTables.has(r.table_name)) lTables.set(r.table_name, { cols: new Set(), idx: [] });
        lTables.get(r.table_name)!.cols.add(r.column_name);
      }
      for (const r of idxs.rows) {
        const m = (r.indexdef as string).match(/CREATE (UNIQUE )?INDEX \S+ ON \S+ USING \w+ \(([^)]*)\)(\s+WHERE.*)?$/);
        if (!m || m[3]) continue;
        const cs = m[2].split(",").map((x) => x.trim().replace(/"/g, "").replace(/\s+(ASC|DESC)$/i, ""));
        if (!cs.every((c) => /^\w+$/.test(c))) continue;
        lTables.get(r.tablename)?.idx.push({ cols: cs, unique: !!m[1] });
      }
      diff("schema->live", sTables, lTables, "schema.prisma", "live DB", true);
      diff("live->schema", lTables, sTables, "live DB", "schema.prisma", false);
      console.log(`live: ${lTables.size} tables compared (information_schema + pg_indexes, read-only)`);
    } catch (e) {
      problems.push(`live: query failed (${(e as Error).message.split("\n")[0].slice(0, 120)})`);
    } finally {
      await pool.end();
    }
  }
}
if (problems.length) {
  for (const p of problems) console.log("DRIFT  " + p);
  console.log(`${problems.length} drift finding(s)`);
  process.exit(1);
}
console.log("OK  no schema/migration/live drift");
