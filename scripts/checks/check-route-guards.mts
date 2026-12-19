// Module 14 (R82) route coverage scan: for every exported HTTP handler in app/api/**, report whether it has
//   CSRF   - withCsrfCheck wrapper (mutating methods only),
//   GUARD  - an auth guard reachable from the route file (direct token OR in a local/@/lib module it imports, depth 3),
//   LIMIT  - a rate limit reachable the same way (public + costly routes only need one).
// A mutating route without CSRF, a non-public route without GUARD, or a PUBLIC_ABUSE route without LIMIT fails the check
// unless it is in the documented allowlists below. Run: npx tsx scripts/checks/check-route-guards.mts [--matrix]
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const METHODS = new Set(["GET", "HEAD", "OPTIONS", ...MUTATING]);

/** Mutating routes that intentionally have no withCsrfCheck. */
export const CSRF_EXCEPTIONS: Record<string, string> = {
  "app/api/webhooks/stripe/route.ts": "Stripe signature verification is the authenticity check",
  "app/api/webhooks/resend/route.ts": "Resend (Svix) signature verification is the authenticity check",
  "app/api/inngest/route.ts": "Inngest signing key",
  "app/api/csp-report/route.ts": "browser sendBeacon report sink (counters only, rate-limited, 8 KB cap)",
  "app/api/storefront/marketing/unsubscribe/route.ts": "RFC 8058 one-click POST from a mail client: HMAC token in the URL is the credential, no cookies (DEC-4)",
  "app/api/auth/[...nextauth]/route.ts": "Auth.js owns CSRF (own csrf token)",
  "app/api/platform-auth/[...nextauth]/route.ts": "Auth.js owns CSRF (own csrf token)",
};

/** Same allowlist as scripts/checks/check-route-wrapping.mts (handlers that are deliberately not withErrorHandling). */
const WRAP_EXCEPTIONS = new Set(["app/api/inngest/route.ts", "app/api/webhooks/stripe/route.ts", "app/api/webhooks/resend/route.ts", "app/api/auth/[...nextauth]/route.ts", "app/api/platform-auth/[...nextauth]/route.ts", "app/api/chat/route.ts"]);

/** Routes with no session guard on purpose (public, token-bearing, or signature-bearing). */
export const PUBLIC_ROUTES: Record<string, string> = {
  "app/api/webhooks/stripe/route.ts": "signature",
  "app/api/webhooks/resend/route.ts": "signature",
  "app/api/inngest/route.ts": "signing key",
  "app/api/auth/[...nextauth]/route.ts": "Auth.js",
  "app/api/platform-auth/[...nextauth]/route.ts": "Auth.js",
  "app/api/csp-report/route.ts": "public beacon",
  "app/api/health/route.ts": "public liveness probe (static body, no data, no DB)",
  "app/api/status/route.ts": "public read-only status feed (no tenant data/PII; 60 s cached DB read)",
  "app/api/health/jobs/route.ts": "bearer HEALTH_JOBS_TOKEN (timing-safe compare) for the external dead-man monitor; 404 when unset; returns job names and ages only",
  "app/api/contact/route.ts": "public form (Turnstile + limiter)",
  "app/api/dashboard/staff/accept-invite/route.ts": "invitee has no session: 256-bit single-use invite token is the credential",
  "app/api/get-started/check-subdomain/route.ts": "public signup wizard read (limiter)",
  "app/api/get-started/resend-draft-link/route.ts": "public signup wizard (limiter)",
  "app/api/get-started/save-draft/route.ts": "public signup wizard draft (signed draft cookie)",
  "app/api/storefront/field-officers/route.ts": "public storefront read (limiter)",
  "app/api/storefront/contact-messages/route.ts": "public storefront contact form (CSRF + per-IP limiter; guests allowed)",
  "app/api/storefront/newsletter/route.ts": "public newsletter sign-up (CSRF + per-IP and per-email limiters, honeypot; generic response)",
  "app/api/storefront/newsletter/confirm/route.ts": "public: single-use 256-bit confirm token is the credential (CSRF + limiter)",
  "app/api/storefront/marketing/unsubscribe/route.ts": "public: HMAC unsubscribe token is the credential (limiter; DEC-4)",
  "app/api/storefront/newsletter/unsubscribe/route.ts": "public: HMAC unsubscribe token is the credential (CSRF + limiter)",
};

/**
 * Public routes that have NO route-level limiter and rely on the edge layer (lib/rate-limit/edge.ts rule "api": 600
 * mutating requests / min / IP, fail open). Anything public that is not listed here must carry its own limiter.
 */
export const PUBLIC_EDGE_ONLY: Record<string, string> = {
  "app/api/webhooks/stripe/route.ts": "never IP-limited (signature)",
  "app/api/webhooks/resend/route.ts": "never IP-limited (signature)",
  "app/api/inngest/route.ts": "never IP-limited (signing key)",
  "app/api/health/route.ts": "read-only static response; edge layer only",
  "app/api/status/route.ts": "GET only, CDN/60 s cached, no cookies; edge layer only",
  "app/api/health/jobs/route.ts": "GET only, bearer token; edge layer only",
  "app/api/auth/[...nextauth]/route.ts": "login limiting happens in credentials-login; internals skipped on purpose",
  "app/api/platform-auth/[...nextauth]/route.ts": "login limiting happens in credentials-login",
  "app/api/dashboard/staff/accept-invite/route.ts": "single-use 256-bit token, not guessable; edge api rule",
  "app/api/get-started/save-draft/route.ts": "per-draft signed cookie; edge api rule 600/min/IP (writes one draft row)",
};

const GUARD_RE =
  /^(guard[A-Z]\w*|require(Platform|Session|Role|Plan|Tenant|Customer|Staff|Mfa|Auth|User)\w*|getTenantSession|getPlatformSession|getServerSession|auth|getCustomerSession|resolveCustomer\w*|verifyInvite\w*|verify\w*Token|constructEvent|resolveTenant\w*|tenantFromRequest|getCurrentCustomer\w*|withTenantAuth\w*|withStaff\w*|withPlatform\w*)$/;
const LIMIT_RE =
  /^(limit|rateLimit\w*|check\w*RateLimit\w*|check\w*Throttle\w*|loginGuard\w*|guardLogin\w*|checkAndReserveAiCostBudget|verifyTotpGuarded|consumeLimit|rateLimited|enforce\w*Limit\w*|createBackoff|loginBackoff|totpBackoff|check\w*Limit\w*|with\w*RateLimit\w*)$/;

const WALK_SKIP = new Set(["node_modules", ".next"]);
function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (WALK_SKIP.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

function resolveImport(root: string, from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts"), base]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const cache = new Map<string, string>();
const read = (f: string) => {
  let s = cache.get(f);
  if (s === undefined) {
    s = fs.readFileSync(f, "utf8");
    cache.set(f, s);
  }
  return s;
};

/** Shared plumbing that every route imports; descending into it would make everything look guarded/limited. */
const NO_DESCEND = /(^|\/)lib\/(with-error-handling|csrf|errors|logger|prisma|api-error|auth-db|resend|audit-actions|utils)(\.ts)?$/;

/** Identifier names used in code (comments and string contents are NOT matched). */
const identCache = new Map<string, string[]>();
function identifiers(file: string): string[] {
  let ids = identCache.get(file);
  if (!ids) {
    const sf = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
    const out: string[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n)) out.push(n.text);
      ts.forEachChild(n, visit);
    };
    visit(sf);
    ids = out;
    identCache.set(file, ids);
  }
  return ids;
}

/** True when the file, or a project-local module it imports (depth-limited, shared plumbing excluded), uses an identifier matching `re`. */
export function reachable(root: string, file: string, re: RegExp, depth = 2, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  if (identifiers(file).some((i) => re.test(i))) return true;
  if (depth === 0) return false;
  const sf = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, false);
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const spec = st.moduleSpecifier.text;
      if (!spec.startsWith("@/lib") && !spec.startsWith(".")) continue;
      if (NO_DESCEND.test(spec.replace(/^@\//, ""))) continue;
      const target = resolveImport(root, file, spec);
      if (target && reachable(root, target, re, depth - 1, seen)) return true;
    }
  }
  return false;
}

/**
 * R11 (SRS 5.6 row 8): there is no storefront review-submission endpoint, so nothing is throttled yet. This guard makes
 * that decision enforceable: any code that creates ProductReview rows outside this allowlist fails the check, so whoever
 * adds a creation path is forced to wire lib/reviews-rate-limit.ts (checkReviewRateLimit, before the insert) and add
 * their file here.
 */
export const REVIEW_CREATORS: Record<string, string> = {
  "lib/demo/provision.ts": "Module 15 demo seed (no request, no abuse surface)",
  "lib/reviews/storefront.ts": "called only by app/api/storefront/products/[id]/reviews/route.ts, which calls checkReviewRateLimit first (route.ts:26)",
};
export function reviewCreators(root: string): string[] {
  const hits: string[] = [];
  const visit = (file: string, rel: string) => {
    const sf = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
    const walkNode = (n: ts.Node) => {
      if (ts.isPropertyAccessExpression(n) && /^(create|createMany|createManyAndReturn|upsert)$/.test(n.name.text)) {
        const t = n.expression;
        if (ts.isPropertyAccessExpression(t) && t.name.text === "productReview") hits.push(rel);
      }
      ts.forEachChild(n, walkNode);
    };
    walkNode(sf);
  };
  const scan = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next") continue;
      const f = path.join(dir, e.name);
      if (e.isDirectory()) scan(f);
      else if (/\.(ts|tsx)$/.test(e.name)) visit(f, path.relative(root, f).replace(/\\/g, "/"));
    }
  };
  for (const d of ["app", "lib", "components"]) scan(path.join(root, d));
  return [...new Set(hits)].filter((h) => !REVIEW_CREATORS[h]);
}

/**
 * SECURITY-REVIEW L-7: PER-HANDLER AST analysis. For every exported mutating handler (POST/PUT/PATCH/DELETE) it resolves the export
 * expression, follows the same-file declarations it references (the local call closure), and reports
 *   wrapped - the export expression is withErrorHandling(...)             csrf  - a withCsrfCheck(...) CALL inside that expression
 *   guard   - a guard identifier in the closure, or in a project module imported BY a binding the closure uses (depth 2)
 * so one guarded PUT can no longer vouch for an unguarded POST in the same file.
 */
export interface HandlerRow {
  method: string;
  wrapped: boolean;
  csrf: boolean;
  guard: boolean;
}

export function handlerRows(root: string, file: string, src = read(file)): HandlerRow[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true);
  const decls = new Map<string, ts.Node>();
  const imports = new Map<string, string>();
  const exportsOf = new Map<string, ts.Node>();
  const isExported = (st: ts.Statement) => ts.canHaveModifiers(st) && ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.importClause) {
      const spec = st.moduleSpecifier.text;
      const c = st.importClause;
      if (c.name) imports.set(c.name.text, spec);
      if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) imports.set(e.name.text, spec);
    }
    if (ts.isFunctionDeclaration(st) && st.name) {
      decls.set(st.name.text, st);
      if (isExported(st) && METHODS.has(st.name.text)) exportsOf.set(st.name.text, st);
    }
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        decls.set(d.name.text, d.initializer);
        if (isExported(st) && METHODS.has(d.name.text)) exportsOf.set(d.name.text, d.initializer);
      }
    }
  }
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const e of st.exportClause.elements) {
        if (!METHODS.has(e.name.text)) continue;
        const n = decls.get((e.propertyName ?? e.name).text);
        if (n) exportsOf.set(e.name.text, n);
      }
    }
  }
  const idsIn = (n: ts.Node, out: Set<string>) => {
    if (ts.isIdentifier(n)) out.add(n.text);
    ts.forEachChild(n, (c) => idsIn(c, out));
  };
  const hasCall = (n: ts.Node, name: string): boolean => {
    let found = false;
    const v = (x: ts.Node) => {
      if (found) return;
      if (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && x.expression.text === name) found = true;
      else ts.forEachChild(x, v);
    };
    v(n);
    return found;
  };
  const rows: HandlerRow[] = [];
  for (const [method, node] of exportsOf) {
    if (!MUTATING.has(method)) continue;
    const closure = new Set<string>();
    const queue: ts.Node[] = [node];
    const ids = new Set<string>();
    while (queue.length) {
      const n = queue.pop()!;
      const local = new Set<string>();
      idsIn(n, local);
      for (const id of local) {
        ids.add(id);
        const d = decls.get(id);
        if (d && !closure.has(id) && d !== node) {
          closure.add(id);
          queue.push(d);
        }
      }
    }
    let guard = false;
    for (const id of ids) {
      if (GUARD_RE.test(id)) { guard = true; break; }
      const spec = imports.get(id);
      if (!spec || (!spec.startsWith("@/lib") && !spec.startsWith("."))) continue;
      if (NO_DESCEND.test(spec.replace(/^@\//, ""))) continue;
      const target = resolveImport(root, file, spec);
      if (target && reachable(root, target, GUARD_RE, 2)) { guard = true; break; }
    }
    const initText = ts.isFunctionDeclaration(node) ? "" : node.getText(sf);
    rows.push({ method, wrapped: initText.startsWith("withErrorHandling("), csrf: hasCall(node, "withCsrfCheck"), guard });
  }
  return rows;
}

export interface RouteRow {
  rel: string;
  methods: string[];
  mutating: boolean;
  csrf: boolean;
  guard: boolean;
  limit: boolean;
  handlers: HandlerRow[];
}

export function methodsOf(src: string, fileName = "route.ts"): string[] {
  const sf = ts.createSourceFile(fileName, src, ts.ScriptTarget.Latest, true);
  const out = new Set<string>();
  for (const st of sf.statements) {
    const exported = ts.canHaveModifiers(st) && ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionDeclaration(st) && exported && st.name && METHODS.has(st.name.text)) out.add(st.name.text);
    if (ts.isVariableStatement(st) && exported) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && METHODS.has(d.name.text)) out.add(d.name.text);
    }
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const e of st.exportClause.elements) if (METHODS.has(e.name.text)) out.add(e.name.text);
    }
  }
  return [...out];
}

export function scanRoutes(root: string): RouteRow[] {
  const rows: RouteRow[] = [];
  for (const f of walk(path.join(root, "app/api")).sort()) {
    const rel = path.relative(root, f).replace(/\\/g, "/");
    const src = read(f);
    const methods = methodsOf(src, f);
    rows.push({
      rel,
      methods,
      mutating: methods.some((m) => MUTATING.has(m)),
      csrf: reachable(root, f, /^withCsrfCheck$/, 0),
      guard: reachable(root, f, GUARD_RE),
      limit: reachable(root, f, LIMIT_RE),
      handlers: handlerRows(root, f, src),
    });
  }
  return rows;
}

export function violations(rows: RouteRow[], root = process.cwd()): string[] {
  const v: string[] = [];
  for (const h of reviewCreators(root)) v.push(`UNTHROTTLED_REVIEW_CREATE ${h}`);
  for (const r of rows) {
    if (r.mutating && !r.csrf && !CSRF_EXCEPTIONS[r.rel]) v.push(`NO_CSRF ${r.rel}`);
    if (!r.guard && !PUBLIC_ROUTES[r.rel]) v.push(`NO_GUARD ${r.rel}`);
    for (const h of r.handlers) {
      // Per-handler (L-7): each mutating export must itself be wrapped, CSRF-checked and guarded; the file-level checks above only
      // prove that SOME handler in the file is.
      if (!h.wrapped && !WRAP_EXCEPTIONS.has(r.rel)) v.push(`HANDLER_UNWRAPPED ${r.rel} ${h.method}`);
      if (!h.csrf && !CSRF_EXCEPTIONS[r.rel]) v.push(`HANDLER_NO_CSRF ${r.rel} ${h.method}`);
      if (!h.guard && !PUBLIC_ROUTES[r.rel]) v.push(`HANDLER_NO_GUARD ${r.rel} ${h.method}`);
    }
    if (PUBLIC_ROUTES[r.rel] && !r.limit && !PUBLIC_EDGE_ONLY[r.rel]) v.push(`PUBLIC_NO_LIMIT ${r.rel}`);
  }
  // Stale allowlist entries are failures too: an exception for a route that no longer exists hides nothing but rots.
  const known = new Set(rows.map((r) => r.rel));
  for (const k of [...Object.keys(CSRF_EXCEPTIONS), ...Object.keys(PUBLIC_ROUTES), ...Object.keys(PUBLIC_EDGE_ONLY)]) {
    if (!known.has(k) && !fs.existsSync(k)) v.push(`STALE_ALLOWLIST ${k}`);
  }
  return v;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("check-route-guards.mts")) {
  const rows = scanRoutes(process.cwd());
  if (process.argv.includes("--matrix")) {
    for (const r of rows) console.log(`${r.rel}\t${r.methods.join("/")}\tcsrf=${r.csrf ? "y" : "-"}\tguard=${r.guard ? "y" : "-"}\tlimit=${r.limit ? "y" : "-"}`);
  }
  const v = violations(rows);
  console.log(`routes=${rows.length} mutating=${rows.filter((r) => r.mutating).length} guarded=${rows.filter((r) => r.guard).length} limited=${rows.filter((r) => r.limit).length} violations=${v.length}`);
  v.forEach((x) => console.log(x));
  process.exit(v.length ? 1 : 0);
}
