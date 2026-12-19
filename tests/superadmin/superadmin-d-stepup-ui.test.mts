// Every API route that calls enforceStepUp must only be called from the UI through stepUpFetch (which opens the StepUpHost
// dialog on 403 mfa_step_up_required and retries once). A bare fetch() to such a route would surface as a dead-end 403 toast.
// Static scan. Run: npx tsx tests/superadmin/superadmin-d-stepup-ui.test.mts
import fs from "node:fs";
import path from "node:path";

let failed = 0;
const ok = (c: boolean, m: string) => { if (!c) { failed++; console.error("FAIL", m); } else console.log("ok  ", m); };

const walk = (d: string, out: string[] = []): string[] => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== ".next") walk(p, out); }
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
};

const routes = walk("app/api").filter((f) => f.endsWith("route.ts") && fs.readFileSync(f, "utf8").includes("enforceStepUp(")).map((f) => f.replace(/\\/g, "/").replace(/^app\/api\//, "").replace(/\/route\.ts$/, ""));
ok(routes.length >= 12, `found ${routes.length} step-up gated routes`);

const clientFiles = [...walk("components/platform"), ...walk("app/(platform)")];
const src = clientFiles.map((f) => ({ f, s: fs.readFileSync(f, "utf8") }));
const hostMounted = fs.readFileSync("app/(platform)/layout.tsx", "utf8").includes("<StepUpHost />");
ok(hostMounted, "StepUpHost is mounted in the platform layout");

for (const r of routes) {
  const url = "/api/" + r;
  // Turn "[id]" into a template placeholder match, escape the rest.
  const re = new RegExp("(\\w+)\\(\\s*[`\"']" + url.split("[id]").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\\\$&")).join("[^`\"']*") + "[^`\"']*[`\"']", "g");
  let callers = 0;
  for (const { f, s } of src) {
    for (const m of s.matchAll(re)) {
      callers++;
      ok(m[1] === "stepUpFetch", `${url} called via ${m[1]} in ${f.replace(/\\/g, "/")}`);
    }
  }
  if (callers === 0) console.log("note", `${url}: no client caller found in components/platform or app/(platform) (server-initiated or links)`);
}
// D-12: a plain <a href> to a gated route dead-ends on a raw JSON 403 when step-up has lapsed.
for (const r of routes) {
  const url = "/api/" + r;
  for (const { f, s: text } of src) {
    const base = url.split("[id]")[0];
    if (new RegExp("href=\\{?[`\"'][^`\"']*" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(text)) ok(false, `${url} linked with <a href> in ${f}`);
  }
}
const legal = fs.readFileSync("app/(platform)/super-admin/settings/legal-acceptance/page.tsx", "utf8");
ok(!/<a href={exportHref}/.test(legal) && legal.includes("StepUpDownloadButton"), "legal-acceptance export uses the step-up download button");
process.exit(failed ? 1 : 0);
