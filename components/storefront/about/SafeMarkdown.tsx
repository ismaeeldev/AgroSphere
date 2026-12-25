import { Fragment, type ReactNode } from "react";

// SF3: a deliberately tiny, XSS-safe Markdown subset for tenant-written text (About story / mission). It never produces HTML
// from the text: everything is built as React elements (React escapes all text), links are limited to http(s) and mailto, and
// there is no image, raw HTML, script, style or event-handler path at all.
//   Blocks: paragraphs (blank-line separated), "## " / "### " headings, "- " or "* " bullet lists, "1. " numbered lists.
//   Inline: **bold**, *italic*, [label](https://url).

const LINK = /\[([^\]\n]{1,200})\]\(([^)\s]{1,2000})\)/;

export function safeHref(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:") return u.href;
    return null;
  } catch {
    return null;
  }
}

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  const push = (node: ReactNode) => out.push(<Fragment key={`${keyBase}-${n++}`}>{node}</Fragment>);
  while (rest.length > 0) {
    const candidates: { idx: number; kind: "link" | "bold" | "italic"; m: RegExpExecArray }[] = [];
    const link = LINK.exec(rest);
    if (link) candidates.push({ idx: link.index, kind: "link", m: link });
    const bold = /\*\*([^*\n]{1,300}?)\*\*/.exec(rest);
    if (bold) candidates.push({ idx: bold.index, kind: "bold", m: bold });
    const italic = /(?<![*\w])\*([^*\n]{1,300}?)\*(?![*\w])/.exec(rest);
    if (italic) candidates.push({ idx: italic.index, kind: "italic", m: italic });
    if (candidates.length === 0) {
      push(rest);
      break;
    }
    candidates.sort((a, b) => a.idx - b.idx);
    const c = candidates[0];
    if (c.idx > 0) push(rest.slice(0, c.idx));
    if (c.kind === "link") {
      const href = safeHref(c.m[2]);
      if (href) {
        const external = !href.startsWith("mailto:");
        push(
          <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})} className="font-medium text-primary-ink underline underline-offset-4">
            {c.m[1]}
          </a>
        );
      } else push(c.m[1]); // an unsafe scheme (javascript:, data:, ...) degrades to plain text
    } else if (c.kind === "bold") push(<strong>{c.m[1]}</strong>);
    else push(<em>{c.m[1]}</em>);
    rest = rest.slice(c.idx + c.m[0].length);
  }
  return out;
}

/** `attrs`: 17.3 edit mode only (data-cms-* of the body field); undefined for visitors. */
export function SafeMarkdown({ text, className, attrs }: { text: string; className?: string; attrs?: Record<string, string> }) {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <div className={className} {...attrs}>
      {blocks.map((block, i) => {
        const key = `b${i}`;
        const lines = block.split("\n");
        if (/^###\s+/.test(block)) return <h3 key={key} className="mt-6 text-xl font-bold tracking-tight">{inline(block.replace(/^###\s+/, ""), key)}</h3>;
        if (/^##\s+/.test(block)) return <h3 key={key} className="mt-6 text-2xl font-bold tracking-tight">{inline(block.replace(/^##\s+/, ""), key)}</h3>;
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          return (
            <ul key={key} className="mt-4 list-disc space-y-1.5 pl-6">
              {lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*]\s+/, ""), `${key}-${j}`)}</li>)}
            </ul>
          );
        }
        if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
          return (
            <ol key={key} className="mt-4 list-decimal space-y-1.5 pl-6">
              {lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*\d+[.)]\s+/, ""), `${key}-${j}`)}</li>)}
            </ol>
          );
        }
        return (
          <p key={key} className="mt-4 first:mt-0">
            {lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inline(l, `${key}-${j}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
