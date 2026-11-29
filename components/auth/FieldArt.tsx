// Abstract field-and-leaf art for the tenant brand panel: terraced furrows, a rising-sun ring set and two leaf outlines.
// Pure SVG in currentColor (the panel sets it to --primary-foreground at low opacity), so it follows any tenant colour. Decorative.
const FURROWS = Array.from({ length: 17 }, (_, r) => {
  const y = 470 + r * 32;
  const a = 8 + r * 2.6;
  return `M-40 ${y} C 140 ${y - a * 2.2}, 300 ${y + a * 2}, 470 ${y - a} S 740 ${y + a * 1.4}, 860 ${y - a * 1.6}`;
});

export function FieldArt() {
  return (
    <svg className="auth-panel__art" viewBox="0 0 800 1000" preserveAspectRatio="xMidYMax slice" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true" focusable="false">
      <g opacity="0.9">
        {[70, 130, 190, 250].map((r) => (
          <circle key={r} cx="640" cy="230" r={r} opacity={1 - r / 330} />
        ))}
      </g>
      <g>
        {FURROWS.map((d, i) => (
          <path key={i} d={d} opacity={0.3 + (i / FURROWS.length) * 0.7} />
        ))}
      </g>
      <g strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M110 380C70 300 90 200 190 140c60 80 50 190-80 240Z" />
        <path d="M110 380C130 310 160 250 190 140" />
        <path d="M300 430C280 370 300 310 370 270c36 56 24 130-70 160Z" opacity="0.7" />
        <path d="M300 430C312 380 335 330 370 270" opacity="0.7" />
      </g>
    </svg>
  );
}
