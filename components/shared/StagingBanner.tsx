// Module 15.1 (SRS 5.12a): makes a staging deployment unmistakable at a glance, on ALL four interfaces (it renders from the
// shared root layout). Gated by ONE flag, NEXT_PUBLIC_IS_STAGING, which is OFF unless it is exactly the string "true": an unset or
// forgotten variable on a production deployment can never show the banner (the safe default is "not staging").
// A small fixed pill (not a full-width bar) so it never covers the fixed top navs; pointer-events-none so it never blocks a click.
// Same high-attention token treatment the project uses for other alerts (text-destructive on bg-destructive/10).
export const STAGING_BANNER_TEXT = "STAGING ENVIRONMENT \u2014 not production";

export function isStagingFlag(value: string | undefined): boolean {
  return value === "true";
}

export function StagingBanner() {
  if (!isStagingFlag(process.env.NEXT_PUBLIC_IS_STAGING)) return null;
  // Optional cosmetic switch: a staging-mode deployment (test Stripe, sandboxed email, no-index) that should look like production to visitors.
  if (process.env.NEXT_PUBLIC_HIDE_STAGING_BANNER === "true") return null;
  return (
    <div
      role="status"
      data-staging-banner
      className="pointer-events-none fixed left-1/2 top-1 z-[120] -translate-x-1/2 rounded-full border border-destructive/40 bg-background px-3 py-0.5 text-xs font-semibold text-destructive shadow-sm"
    >
      <span className="rounded-full bg-destructive/10 px-1">{STAGING_BANNER_TEXT}</span>
    </div>
  );
}
