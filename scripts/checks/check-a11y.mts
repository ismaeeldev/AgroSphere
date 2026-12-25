// Module 14.7 static accessibility scan (WCAG 2.1 AA, code level). Run: npx tsx scripts/checks/check-a11y.mts
// AST scan of every .tsx under app/ and components/. Exits 1 on any finding not in ALLOWLIST (key = "rule|relpath").
// Complements (does not replace) real browser / assistive-technology verification.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export const ALLOWLIST: Record<string, string> = {
  "no-focus-outline|components/dashboard/case-studies/CaseStudyEditorClient.tsx": "tag input sits in a container with focus-within ring",
  "dialog-title|components/dashboard/orders/RefundDialog.tsx": "DialogTitle lives in the RefundForm child rendered inside DialogContent",
};

export type Finding = { rule: string; line: number; msg: string };

const INTERACTIVE = new Set(["a", "button", "input", "select", "textarea", "summary", "option", "details"]);
const NONINTERACTIVE = new Set(["div", "span", "li", "p", "section", "article", "td", "tr", "img", "svg", "ul", "header", "footer", "main", "nav"]);

function attrs(el: ts.JsxOpeningLikeElement) {
  const m = new Map<string, ts.JsxAttribute>();
  const spread = el.attributes.properties.some((p) => ts.isJsxSpreadAttribute(p));
  for (const p of el.attributes.properties) if (ts.isJsxAttribute(p)) m.set(p.name.getText(), p);
  return { m, spread };
}
function strOf(a?: ts.JsxAttribute): string | null {
  if (!a?.initializer) return null;
  if (ts.isStringLiteral(a.initializer)) return a.initializer.text;
  if (ts.isJsxExpression(a.initializer) && a.initializer.expression) {
    const e = a.initializer.expression;
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
    return e.getText();
  }
  return null;
}
/** Visible/accessible text of an element's children ("sr-text" for sr-only spans, " {expr} " for expressions). */
function textOf(n: ts.JsxElement | ts.JsxFragment): string {
  let t = "";
  for (const c of n.children) {
    if (ts.isJsxText(c)) t += c.text;
    else if (ts.isJsxExpression(c) && c.expression) t += ts.isStringLiteralLike(c.expression) ? c.expression.text : " {expr} ";
    else if (ts.isJsxElement(c)) {
      const open = c.openingElement.attributes.getText();
      if (/sr-only/.test(open) || /aria-label=/.test(open)) t += " sr-text ";
      else t += textOf(c);
    } else if (ts.isJsxSelfClosingElement(c)) {
      if (/^[A-Z]/.test(c.tagName.getText()) && /^(Highlighted|Trans)/.test(c.tagName.getText())) t += " comp-text ";
      const open = c.attributes.getText();
      // a custom component (capitalized) with text-ish props may render a name; treat label/children props as text
      if (/aria-label=|\blabel=|\bchildren=|\btitle=/.test(open) && !/aria-hidden/.test(open)) t += " prop-text ";
    }
  }
  return t;
}

export function scanSource(src: string, file = "x.tsx"): Finding[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Finding[] = [];
  const add = (n: ts.Node, rule: string, msg: string) => out.push({ rule, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, msg });
  const isUi = /(^|\/)components\/ui\//.test(file.replace(/\\/g, "/"));

  function checkOutline(n: ts.Node, text: string) {
    if (!/(^|\s)outline-(none|0)(\s|$)/.test(text)) return;
    let anc: ts.Node | undefined = n.parent;
    while (anc && !ts.isCallExpression(anc) && !ts.isJsxAttribute(anc)) anc = anc.parent;
    let el: ts.Node | undefined = n;
    while (el && !ts.isJsxOpeningElement(el) && !ts.isJsxSelfClosingElement(el)) el = el.parent;
    const ctx = (anc ? anc.getText() : text) + (el ? el.getText() : "");
    if (/FOCUS|tabIndex=\{-1\}/.test(ctx)) return; // project focus-ring token / programmatic focus target
    const repl = /(focus-visible:|focus:|group-focus-visible:|has-\[:focus-visible\]:|peer-focus-visible:|focus-within:)(ring|border|outline|shadow|bg-|underline)/.test(text);
    if (!repl) add(n, "no-focus-outline", `outline removed without focus replacement: "${text.slice(0, 80)}"`);
  }

  function visit(n: ts.Node) {
    if (ts.isStringLiteralLike(n) && /outline-(none|0)\b/.test(n.text) && !isUi) checkOutline(n, n.text);
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = n.tagName.getText();
      const { m, spread } = attrs(n);
      const lower = tag === tag.toLowerCase();
      const container = ts.isJsxOpeningElement(n) ? (n.parent as ts.JsxElement) : null;

      if ((tag === "img" || tag === "Image") && !m.has("alt") && !spread) add(n, "img-alt", `<${tag}> without alt`);
      const alt = strOf(m.get("alt"));
      if (alt && /(^|\s)(image|picture|photo|graphic) of\b|\b(photo|image|picture)\s*$/i.test(alt)) add(n, "img-redundant-alt", `redundant alt: "${alt}"`);

      const ti = strOf(m.get("tabIndex"));
      if (ti && /^[1-9]\d*$/.test(ti)) add(n, "positive-tabindex", `tabIndex=${ti}`);

      if (lower && NONINTERACTIVE.has(tag) && m.has("onClick") && !spread) {
        const role = strOf(m.get("role"));
        const decorative = role === "presentation" || role === "none";
        const keyed = m.has("onKeyDown") || m.has("onKeyUp") || m.has("onKeyPress");
        if (!decorative && role !== "option" && !(role && /^(button|link|menuitem|tab|checkbox|switch)$/.test(role) && keyed)) {
          add(n, "click-non-interactive", `<${tag} onClick> without interactive role + key handler`);
        }
      }

      const isBtn = tag === "button" || tag === "Button";
      if ((isBtn || tag === "a") && container && !spread) {
        const named = m.has("aria-label") || m.has("aria-labelledby") || m.has("title");
        if (!named && textOf(container).replace(/\s+/g, "") === "") add(n, "icon-only-name", `<${tag}> has no text and no aria-label`);
      }
      if ((isBtn || tag === "a" || tag === "Link") && container) {
        const t = textOf(container).trim().toLowerCase().replace(/\s+/g, " ");
        if (/^(click here|here|read more|more|learn more)$/.test(t) && !m.has("aria-label")) add(n, "link-text", `vague link text "${t}"`);
      }
      if (lower && (tag === "input" || tag === "select" || tag === "textarea") && !spread) {
        const type = strOf(m.get("type"));
        if (type !== "hidden" && strOf(m.get("aria-hidden")) !== "true" && !m.has("aria-label") && !m.has("aria-labelledby") && !m.has("id") && !m.has("title")) {
          let p: ts.Node | undefined = n.parent;
          let inLabel = false;
          while (p) {
            if (ts.isJsxElement(p) && p.openingElement.tagName.getText() === "label") { inLabel = true; break; }
            p = p.parent;
          }
          if (!inLabel) add(n, "input-label", `<${tag}> has no id/aria-label/label wrapper`);
        }
      }
      if (lower && tag === "html" && !m.has("lang")) add(n, "html-lang", "<html> without lang");
      if (lower && tag === "iframe" && !m.has("title")) add(n, "iframe-title", "<iframe> without title");
      if (lower && tag === "table" && container && !/<th[\s>]|<TableHead[\s>]/.test(container.getText())) add(n, "table-headers", "<table> without <th>");
      if (lower && /^h[1-6]$/.test(tag) && container && textOf(container).replace(/\s/g, "") === "" && !m.has("aria-label")) add(n, "empty-heading", `<${tag}> empty`);
      if (strOf(m.get("aria-hidden")) === "true" && INTERACTIVE.has(tag) && !m.has("tabIndex")) add(n, "aria-hidden-focusable", `<${tag} aria-hidden="true"> is focusable`);
    }
    if (ts.isJsxElement(n)) {
      const tag = n.openingElement.tagName.getText();
      if (tag === "DialogContent" || tag === "AlertDialogContent" || tag === "SheetContent") {
        const body = n.getText();
        if (!/(DialogTitle|SheetTitle|DialogHeader|SheetHeader)/.test(body) && !/aria-label(ledby)?=/.test(n.openingElement.getText())) add(n, "dialog-title", `<${tag}> has no title`);
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  return out;
}

function walk(d: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** Cross-file checks: lang, landmarks, skip links, reduced-motion. */
export function structuralChecks(root: string): Finding[] {
  const out: Finding[] = [];
  const rd = (f: string) => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), "utf8") : "");
  if (!/prefers-reduced-motion:\s*reduce/.test(rd("app/globals.css"))) out.push({ rule: "reduced-motion", line: 0, msg: "globals.css lacks a prefers-reduced-motion block" });
  if (!/<html[^>]*lang=/.test(rd("app/layout.tsx"))) out.push({ rule: "html-lang", line: 0, msg: "root layout <html> lacks lang" });
  for (const l of ["app/(marketing)/layout.tsx", "app/(dashboard)/layout.tsx", "app/(platform)/layout.tsx", "components/storefront/layout/ClientLayoutWrapper.tsx", "components/auth/DashboardAuthShell.tsx", "components/auth/ConsoleShell.tsx"]) { // login/invite/reset screens render outside their app shells (R73): the auth shells carry the skip link + main landmark
    const src = rd(l);
    if (!/<SkipLink/.test(src)) out.push({ rule: "skip-link", line: 0, msg: l + ": no SkipLink" });
    if (!/id="main-content"/.test(src)) out.push({ rule: "landmark-main", line: 0, msg: l + ": no main#main-content" });
  }
  return out;
}

export function scanAll(root: string) {
  const findings: { file: string; f: Finding }[] = [];
  let files = 0;
  for (const dir of ["app", "components"]) {
    for (const f of walk(path.join(root, dir))) {
      files++;
      const rel = path.relative(root, f).replace(/\\/g, "/");
      for (const x of scanSource(fs.readFileSync(f, "utf8"), rel)) findings.push({ file: rel, f: x });
    }
  }
  for (const x of structuralChecks(root)) findings.push({ file: "(structural)", f: x });
  return { files, findings: findings.filter((x) => !ALLOWLIST[`${x.f.rule}|${x.file}`]) };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("check-a11y.mts")) {
  const r = scanAll(process.cwd());
  console.log(`files=${r.files} allowlisted=${Object.keys(ALLOWLIST).length} findings=${r.findings.length}`);
  r.findings.forEach((x) => console.log(`${x.f.rule} ${x.file}:${x.f.line} ${x.f.msg}`));
  process.exit(r.findings.length ? 1 : 0);
}
