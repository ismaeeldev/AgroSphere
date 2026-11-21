"use client";

import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import GithubSlugger from "github-slugger";
import { Container } from "@/components/shared/Container";

interface LegalDocumentViewProps {
  title: string;
  version: number;
  effectiveDate: Date;
  content: string;
}

interface TocEntry {
  slug: string;
  text: string;
}

// Uses the real `github-slugger` package — the exact library rehype-slug itself calls server-side
// inside ReactMarkdown — rather than a hand-rolled approximation. A hand-rolled regex here
// previously produced mismatched hrefs for any heading containing punctuation rehype-slug strips
// differently than a naive `\s+` collapse would predict (confirmed empirically: a heading like
// `## Section 1: "Special" Terms & Conditions` rehype-slug's real Unicode-aware stripping pass
// removes `&` with no replacement space, yielding a double hyphen `terms--conditions`, which
// `\s+` → `-` collapsed into a single hyphen — a real TOC-link-doesn't-match-the-actual-anchor
// bug, not a hypothetical one). Using the real library removes this whole class of drift.
function extractH2Headings(markdown: string): TocEntry[] {
  const slugger = new GithubSlugger();
  const lines = markdown.split("\n");
  const entries: TocEntry[] = [];
  for (const line of lines) {
    const match = line.match(/^##\s+(.+)$/);
    if (!match) continue;
    const text = match[1].trim();
    // slugger.slug() tracks occurrences internally and appends -1, -2, ... for duplicates in
    // first-seen order, exactly matching rehype-slug's own duplicate-heading behavior.
    const slug = slugger.slug(text);
    entries.push({ slug, text });
  }
  return entries;
}

// Shared reading-experience chrome for all 3 legal document pages (Terms/Privacy/DPA) — per
// 4.9's UI Reference: max-w-3xl reading width, prose typography, a version/date header block
// distinct from the document body, and a table of contents that's a sticky left sidebar on
// desktop and a collapsible "Jump to section" accordion on mobile (never simply omitted below
// lg:). Markdown-only rendering — rehype-raw is never enabled and this content is never passed
// through dangerouslySetInnerHTML, regardless of its platform-owner-authored origin.
export function LegalDocumentView({ title, version, effectiveDate, content }: LegalDocumentViewProps) {
  const toc = useMemo(() => extractH2Headings(content), [content]);
  const [activeSlug, setActiveSlug] = useState<string | null>(null);

  // TOC links are plain `#slug` anchors — the browser's native jump is instant with no smooth
  // scroll by default. Scoped to this component's mount (not a global `html { scroll-behavior }`
  // change, which would also alter anchor behavior on every other page in the app) via the
  // standard CSS scroll-behavior property set directly on the root scrolling element. This is
  // plain CSS, not a JS animation library — the appropriate register for this page's explicit
  // "considered tool, not decorative" requirement, and (unlike an entrance/reveal animation)
  // scroll-behavior: smooth is not something prefers-reduced-motion:reduce users typically want
  // suppressed, so no separate reduced-motion guard is needed here.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = "smooth";
    return () => {
      root.style.scrollBehavior = previous;
    };
  }, []);

  useEffect(() => {
    if (toc.length === 0) return;
    const headingEls = toc
      .map((entry) => document.getElementById(entry.slug))
      .filter((el): el is HTMLElement => el !== null);
    if (headingEls.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length > 0) {
          setActiveSlug(visible[0].target.id);
        }
      },
      { rootMargin: "-96px 0px -70% 0px" }
    );
    headingEls.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [toc]);

  // Pinned to UTC: effectiveDate is a calendar date stored at UTC midnight, and an un-pinned format would show the previous day
  // west of UTC and could differ between the server render and the browser (hydration mismatch).
  const parsed = new Date(effectiveDate);
  const formattedDate = Number.isNaN(parsed.getTime())
    ? null
    : parsed.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

  return (
    <div className="pb-20 pt-28 sm:pt-32 print:pt-0">
      <Container>
        <p className="mx-auto mb-4 max-w-5xl text-xs font-semibold uppercase tracking-[0.16em] text-primary-ink">Legal</p>
        <h1 className="mx-auto max-w-5xl text-balance font-display text-4xl font-semibold leading-[1.05] tracking-[-0.03em] text-foreground [overflow-wrap:anywhere] sm:text-7xl">{title}</h1>
      </Container>

      <div className="mx-auto mt-12 max-w-5xl px-4 sm:px-6 lg:px-8">
        {/* Mobile "Jump to section" — a collapsible accordion, never simply omitted below lg:. */}
        {toc.length > 0 && (
          <details className="mb-8 rounded-xl border bg-card px-4 print:hidden lg:hidden">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-foreground focus-visible:ring-2 focus-visible:ring-ring">Jump to section</summary>
            <nav aria-label="Jump to section" className="flex flex-col pb-2">
              {toc.map((entry) => (
                <a
                  key={entry.slug}
                  href={`#${entry.slug}`}
                  className="flex min-h-11 items-center text-sm text-muted-foreground [overflow-wrap:anywhere] hover:text-foreground"
                >
                  {entry.text}
                </a>
              ))}
            </nav>
          </details>
        )}

        <div className={toc.length > 0 ? "lg:grid lg:grid-cols-[14rem_1fr] lg:gap-12" : ""}>
          {/* Desktop sticky sidebar TOC — the grid-template-columns above is intentionally
              conditional: a document with zero ## headings (e.g. the unseeded placeholder) has no
              TOC to reserve a column for, so skipping the grid classes entirely lets the content
              column center naturally via its own mx-auto instead of being squeezed into a
              1fr track beside an empty 14rem gap. */}
          {toc.length > 0 && (
            <nav aria-label="Table of contents" className="hidden print:hidden lg:sticky lg:top-24 lg:block lg:h-fit lg:max-h-[calc(100svh-7rem)] lg:overflow-y-auto lg:pr-2">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                On this page
              </p>
              <ul className="flex flex-col gap-2 border-l">
                {toc.map((entry) => (
                  <li key={entry.slug}>
                    <a
                      href={`#${entry.slug}`}
                      aria-current={activeSlug === entry.slug ? "location" : undefined}
                      className={
                        "-ml-px block border-l-2 py-1 pl-3 text-sm transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-200 hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:hover:translate-x-0 [overflow-wrap:anywhere] " +
                        (activeSlug === entry.slug
                          ? "border-primary-ink font-medium text-foreground"
                          : "border-transparent text-muted-foreground hover:text-foreground")
                      }
                    >
                      {entry.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <div className="mx-auto w-full max-w-3xl">
            <div className="mb-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-b pb-6 font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
              <span className="rounded-md border bg-muted px-2.5 py-1 font-medium text-foreground">Version {version}</span>
              {formattedDate ? <span className="px-1">Effective {formattedDate}</span> : null}
            </div>

            {/* prose-headings:scroll-mt-24 gives a TOC-jumped heading breathing room from the
                page's sticky chrome above it — without this, a heading lands flush against the
                viewport top with zero visual separation (confirmed empirically: getBoundingClientRect().top
                === 0 after a real TOC click, before this fix). */}
            <div className="prose max-w-none break-words text-base leading-[1.75] prose-h2:mt-14 prose-h2:border-t prose-h2:pt-8 prose-h2:text-2xl prose-h2:tracking-[-0.02em] prose-h3:text-lg prose-li:my-1 prose-blockquote:font-normal prose-blockquote:not-italic prose-blockquote:text-muted-foreground [&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none print:text-sm print:leading-6 prose-headings:scroll-mt-24 prose-headings:font-display prose-a:font-medium prose-a:underline-offset-4 [&_table]:block [&_table]:overflow-x-auto [--tw-prose-body:var(--foreground)] [--tw-prose-headings:var(--foreground)] [--tw-prose-lead:var(--muted-foreground)] [--tw-prose-links:var(--primary-ink)] [--tw-prose-bold:var(--foreground)] [--tw-prose-counters:var(--muted-foreground)] [--tw-prose-bullets:var(--muted-foreground)] [--tw-prose-hr:var(--border)] [--tw-prose-quotes:var(--foreground)] [--tw-prose-quote-borders:var(--border)] [--tw-prose-captions:var(--muted-foreground)] [--tw-prose-code:var(--foreground)] [--tw-prose-pre-code:var(--foreground)] [--tw-prose-pre-bg:var(--muted)] [--tw-prose-th-borders:var(--border)] [--tw-prose-td-borders:var(--border)]">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeSlug, [rehypeAutolinkHeadings, { behavior: "wrap", properties: { className: ["not-prose", "no-underline"] } }]]}
                // The page title above is the only h1: a leading "# Title" inside the document body is demoted so the page keeps one h1.
                components={{
                  // eslint-disable-next-line @typescript-eslint/no-unused-vars
                  h1: ({ node, ...rest }) => <h2 {...rest} />,
                }}
              >
                {content}
              </ReactMarkdown>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
