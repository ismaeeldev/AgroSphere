// Module 7.2 — renders a CMS headline with its `highlight` fragment wrapped in the accent span the
// original hardcoded JSX used (e.g. "Why Choose <span class=text-secondary>AgroSphere</span>").
// A highlight that is empty or not found in the headline renders the headline plain — never
// throws, never drops text.
export function Highlighted({
  text,
  highlight,
  className = "text-primary-ink",
}: {
  text: string;
  highlight: string;
  className?: string;
}) {
  const at = highlight ? text.lastIndexOf(highlight) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <span className={className}>{highlight}</span>
      {text.slice(at + highlight.length)}
    </>
  );
}
