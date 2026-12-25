// Module 15 - scans files that git tracks OR would add (not ignored) for committed-looking secrets. NEVER prints a secret:
// only file, line number and the rule name. Read-only git (ls-files).   npx tsx scripts/checks/check-secrets-in-repo.mts
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..", "..");
export const RULES: [string, RegExp][] = [
  ["stripe-secret-key", /\b[sr]k_(live|test)_[A-Za-z0-9]{16,}/],
  ["stripe-webhook-secret", /\bwhsec_[A-Za-z0-9]{16,}/],
  ["resend-key", /\bre_[A-Za-z0-9]{20,}/],
  ["openai-key", /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/],
  ["anthropic-key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["private-key-block", /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/],
  ["db-url-with-password", /postgres(ql)?:\/\/[^:\s/@]+:(?!(?:password|PASSWORD|CHANGE_ME[A-Z_]*|x+|\*+|<[^>]*>|\$\{?\w+\}?|pass|secret)@)[^@\s'"`]{4,}@/],
  ["aws-access-key", /\bAKIA[0-9A-Z]{16}\b/],
];
export function scanText(text: string): { line: number; rule: string }[] {
  const hits: { line: number; rule: string }[] = [];
  text.split("\n").forEach((l, i) => {
    if (l.length < 2000) for (const [rule, re] of RULES) if (re.test(l)) hits.push({ line: i + 1, rule });
  });
  return hits;
}
export const FORBIDDEN_PATH = /(^|\/)(\.env(\.(?!example$)[^/]*)?|[^/]*\.pem|[^/]*\.p12|[^/]*\.pfx|id_rsa|debug-log\.txt|nul|[^/]*\.tsbuildinfo)$/;

if (process.argv[1]?.endsWith("check-secrets-in-repo.mts")) {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 64e6 }).split("\n").filter(Boolean);
  let problems = 0;
  for (const f of files) {
    const p = path.join(root, f);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (FORBIDDEN_PATH.test(f)) { console.log(`FAIL  ${f}  file type that must not be committed`); problems++; continue; }
    if (st.size > 5e6) { console.log(`WARN  ${f}  large artifact (${(st.size / 1e6).toFixed(1)} MB)`); continue; }
    if (/\.(png|jpe?g|webp|gif|ico|woff2?|pdf|zip)$/i.test(f) || f.endsWith("package-lock.json")) continue;
    const buf = readFileSync(p);
    if (buf.includes(0)) continue;
    for (const h of scanText(buf.toString("utf8"))) { console.log(`FAIL  ${f}:${h.line}  ${h.rule}`); problems++; }
  }
  console.log(`${files.length} files scanned (tracked + untracked-not-ignored), ${problems} problem(s). Values are never printed.`);
  process.exit(problems ? 1 : 0);
}
