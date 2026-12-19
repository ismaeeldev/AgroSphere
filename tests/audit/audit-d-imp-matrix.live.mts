// Audit D LIVE (HTTP): with a REAL impersonation cookie on a throwaway tenant host, every mutating app/api route must refuse (read-only, SD-117/118).
// Run: IMP_COOKIES=<scratchpad json> IMP_HOST=auditd2.localhost:3300 npx tsx tests/audit/audit-d-imp-matrix.live.mts   (never writes the cookie anywhere)
import fs from "node:fs"; import path from "node:path";
const host = process.env.IMP_HOST ?? "auditd2.localhost:3300";
const cookies = JSON.parse(fs.readFileSync(process.env.IMP_COOKIES!, "utf8")) as { name: string; value: string }[];
const cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
const SKIP = [/^\/api\/impersonation-end/, /^\/api\/webhooks/, /^\/api\/inngest/, /^\/api\/super-admin/, /^\/api\/platform/, /^\/api\/auth\/\[/, /^\/api\/health/];
const routes: { url: string; methods: string[] }[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === "route.ts") {
  const s = fs.readFileSync(p, "utf8"); const ms = [...s.matchAll(/export (?:const|async function) (POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]); if (!ms.length) continue;
  const url = "/" + path.relative("app", path.dirname(p)).split(path.sep).filter((x) => !/^\(.*\)$/.test(x)).join("/").replace(/\[\.\.\.[^\]]+\]/g, "x").replace(/\[[^\]]+\]/g, "cmwkdju9v00003oulq91n3ffs");
  if (!SKIP.some((r) => r.test(url))) routes.push({ url, methods: [...new Set(ms)] }); } } };
walk("app/api");
const rows: string[] = []; let bad = 0;
for (const r of routes) for (const m of r.methods) {
  let status = -1; let err = "";
  try {
    const res = await fetch(`http://${host}${r.url}`, { method: m, redirect: "manual", signal: AbortSignal.timeout(60000), headers: { cookie, origin: `http://${host}`, "content-type": "application/json" }, body: m === "DELETE" ? undefined : "{}" });
    status = res.status; const t = await res.text(); try { err = JSON.parse(t).error ?? ""; } catch { err = t.slice(0, 40); }
  } catch (e) { err = String(e).slice(0, 40); }
  const ok = status === 403 && /read_only/.test(err);
  const neutral = [401, 404, 405].includes(status);
  if (!ok && !neutral) bad++;
  rows.push(`${ok ? "OK  " : neutral ? "n/a " : "CHK "} ${m.padEnd(6)} ${r.url} -> ${status} ${err}`);
}
console.log(rows.join("\n")); console.log(`routes=${rows.length} needs-review=${bad}`);
