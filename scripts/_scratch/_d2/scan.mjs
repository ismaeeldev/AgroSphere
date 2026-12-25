import fs from "node:fs";
import path from "node:path";
const files = [];
(function w(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".next", "tests", "scripts", "components"].includes(e.name)) continue;
      w(p);
    } else if (/\.ts$/.test(e.name)) files.push(p);
  }
})(".");
const SAFE = /^(escapeHtml|esc|e|h|safe|html|money|fmt|encodeURIComponent)\(|^(url|link|href|resumeUrl|\w*Url|\w*Link|\w*URL|rows|body|items|list|lines|\w*Html|\w*HTML|cta|button|footer|n|i|\w*Count|\w*Total|\w*total)$/;
for (const f of files) {
  const txt = fs.readFileSync(f, "utf8");
  if (!/emails\.send|sendEmailOrThrow|html/.test(txt)) continue;
  txt.split("\n").forEach((l, i) => {
    if (!/<\/?(p|a|td|th|strong|li|h\d|div|span|b|tr|br)\b/.test(l)) return;
    const re = /\$\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(l))) {
      const x = m[1].trim();
      if (SAFE.test(x)) continue;
      console.log(`${f}:${i + 1}: \${${x}}`);
    }
  });
}
