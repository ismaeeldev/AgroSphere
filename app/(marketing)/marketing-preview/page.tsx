// Provisional path. In production this route group's root page serves "/" on the
// root domain (agrosphere.com, no subdomain) — see SRS 0.3a. It cannot physically
// live at app/(marketing)/page.tsx yet because (storefront)/page.tsx already claims
// "/" and there is no middleware.ts to disambiguate by hostname (that's a later,
// dedicated module — SRS 5.1.7). Move this file back to app/(marketing)/page.tsx
// once that middleware exists and rewrites root-domain "/" requests here.
export default function MarketingPage() {
  return <div>Marketing Site — built in Module 4</div>;
}
