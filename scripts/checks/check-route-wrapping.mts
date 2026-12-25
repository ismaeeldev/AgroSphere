// Module 14.2 honesty scan: every exported HTTP handler in app/api/** must be wrapped with
// withErrorHandling, except the documented allowlist. Run: npx tsx scripts/checks/check-route-wrapping.mts
// Exits 1 listing unwrapped handlers (so a newly added unwrapped route fails the check).
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export const ALLOWLIST: Record<string, string> = {
  "app/api/inngest/route.ts": "Inngest serve(): own signing/retry semantics",
  "app/api/webhooks/stripe/route.ts": "webhook: Stripe retry semantics need handler-chosen 4xx/5xx, no Prisma 4xx remapping",
  "app/api/webhooks/resend/route.ts": "webhook: provider retry semantics need handler-chosen 4xx/5xx (invalid signature 400, unconfigured 501)",
  "app/api/auth/[...nextauth]/route.ts": "Auth.js owns its error pages/redirects",
  "app/api/platform-auth/[...nextauth]/route.ts": "Auth.js owns its error pages/redirects",
  "app/api/chat/route.ts": "NDJSON streaming route",
};
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

/** Returns the list of exported HTTP handler names in `src` that are NOT wrapped. */
export function unwrappedHandlers(src: string, fileName = "route.ts"): string[] {
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.Latest, true);
  const bad: string[] = [];
  for (const st of sf.statements) {
    const exported = ts.canHaveModifiers(st) && ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(st) && exported && st.name && METHODS.has(st.name.text)) bad.push(st.name.text);
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const e of st.exportClause.elements) if (METHODS.has(e.name.text)) bad.push(e.name.text);
    }
    if (ts.isVariableStatement(st) && exported) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && METHODS.has(d.name.text) && !(d.initializer?.getText(sf) ?? "").startsWith("withErrorHandling(")) bad.push(d.name.text);
      }
    }
  }
  return bad;
}

function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

export function scanAll(root: string) {
  const unwrapped: string[] = [];
  let routes = 0;
  for (const f of walk(path.join(root, "app/api"))) {
    routes++;
    const rel = path.relative(root, f).replace(/\\/g, "/");
    if (ALLOWLIST[rel]) continue;
    const bad = unwrappedHandlers(fs.readFileSync(f, "utf8"), f);
    if (bad.length) unwrapped.push(`${rel}: ${bad.join(",")}`);
  }
  return { routes, unwrapped };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("check-route-wrapping.mts")) {
  const r = scanAll(process.cwd());
  console.log(`routes=${r.routes} allowlisted=${Object.keys(ALLOWLIST).length} unwrapped=${r.unwrapped.length}`);
  r.unwrapped.forEach((u) => console.log("UNWRAPPED " + u));
  process.exit(r.unwrapped.length ? 1 : 0);
}
