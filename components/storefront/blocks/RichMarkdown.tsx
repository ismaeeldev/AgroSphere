import { Fragment, type ReactNode } from "react";
import { parseMarkdown, type Inline, type MdBlock } from "@/lib/storefront/safe-markdown";
import { LINK_REL_EXTERNAL, isExternalLink } from "@/lib/cms/links";

// Module 17.12: renders the AST of lib/storefront/safe-markdown.ts as React elements. Element allow-list: p, strong, em, ul, ol, li, a, h2-h4, br.
// No raw-HTML injection API, no images; React escapes every text node. Links carry rel="noopener noreferrer nofollow ugc" when they leave the store.
function renderInline(nodes: Inline[], key: string): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}-${i}`;
    switch (n.t) {
      case "text":
        return <Fragment key={k}>{n.v}</Fragment>;
      case "br":
        return <br key={k} />;
      case "strong":
        return <strong key={k}>{renderInline(n.c, k)}</strong>;
      case "em":
        return <em key={k}>{renderInline(n.c, k)}</em>;
      case "a":
        return (
          <a key={k} href={n.href} {...(isExternalLink(n.href) ? { target: "_blank", rel: LINK_REL_EXTERNAL } : {})} className="font-medium text-primary-ink underline underline-offset-4">
            {renderInline(n.c, k)}
          </a>
        );
    }
  });
}

function renderBlock(b: MdBlock, i: number): ReactNode {
  const key = `b${i}`;
  switch (b.t) {
    case "p":
      return <p key={key} className="mt-4 first:mt-0">{renderInline(b.c, key)}</p>;
    case "h": {
      const cls = b.level === 2 ? "mt-6 text-2xl font-bold tracking-tight" : b.level === 3 ? "mt-6 text-xl font-bold tracking-tight" : "mt-5 text-lg font-semibold";
      const inner = renderInline(b.c, key);
      return b.level === 2 ? <h2 key={key} className={cls}>{inner}</h2> : b.level === 3 ? <h3 key={key} className={cls}>{inner}</h3> : <h4 key={key} className={cls}>{inner}</h4>;
    }
    case "ul":
      return <ul key={key} className="mt-4 list-disc space-y-1.5 pl-6">{b.items.map((it, j) => <li key={j}>{renderInline(it, `${key}-${j}`)}</li>)}</ul>;
    case "ol":
      return <ol key={key} className="mt-4 list-decimal space-y-1.5 pl-6">{b.items.map((it, j) => <li key={j}>{renderInline(it, `${key}-${j}`)}</li>)}</ol>;
  }
}

/** `attrs`: edit mode only (data-cms-* of the body field). */
export function RichMarkdown({ text, className, attrs }: { text: string; className?: string; attrs?: Record<string, string> }) {
  return (
    <div className={className} {...attrs}>
      {parseMarkdown(text).map(renderBlock)}
    </div>
  );
}
