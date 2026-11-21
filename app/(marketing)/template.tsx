// Page transition between marketing routes: a 200ms opacity-only CSS fade (templates remount per route). No JS, no
// transform (a transformed ancestor would break position:fixed/sticky descendants), no pre-hydration blank: the
// animation starts at first paint of the server HTML. Reduced motion is handled in globals.css (.mk-page).
export default function MarketingTemplate({ children }: { children: React.ReactNode }) {
  return <div className="mk-page">{children}</div>;
}
