import { Fingerprint, Leaf, LockKeyhole, ScrollText } from "lucide-react";
import { SkipLink } from "@/components/shared/SkipLink";
import { resolvePlatformEnv } from "@/lib/auth-ui/platform-env";
import { StatusPill } from "./StatusPill";
import { UtcClock } from "./UtcClock";
import "./auth.css";

const POSTURE = [
  { icon: LockKeyhole, title: "Encrypted session", sub: "Signed, HttpOnly cookie. Revoked server-side on sign-out.", status: "Active" },
  { icon: Fingerprint, title: "MFA required", sub: "A TOTP code is mandatory for every platform account.", status: "Enforced" },
  { icon: ScrollText, title: "Audit-logged", sub: "Privileged actions are recorded with actor and time.", status: "On" },
] as const;

function Radar() {
  return (
    <svg className="auth-radar" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true" focusable="false">
      {[96, 72, 48, 24].map((r) => (
        <circle key={r} cx="100" cy="100" r={r} />
      ))}
      <path d="M100 4v192M4 100h192" opacity="0.6" />
      <g className="sweep">
        <path d="M100 100L196 100" strokeWidth="1.4" />
        <path d="M100 100L196 100A96 96 0 0 0 168 32Z" fill="currentColor" stroke="none" opacity="0.18" />
      </g>
    </svg>
  );
}

/**
 * Super Admin frame (light-only, platform palette, no tenant branding): blueprint grid canvas, platform badge + environment pill on top,
 * a "console frame" holding the security readout (lg+) beside the form pane, and the security cues as a status strip underneath.
 * `readout` = false renders the form pane alone (compact states such as 403).
 */
export function ConsoleShell({ children, readout = true, wide = false }: { children: React.ReactNode; readout?: boolean; wide?: boolean }) {
  const env = resolvePlatformEnv({ NODE_ENV: process.env.NODE_ENV, VERCEL_ENV: process.env.VERCEL_ENV, NEXT_PUBLIC_IS_STAGING: process.env.NEXT_PUBLIC_IS_STAGING, NEXT_PUBLIC_HIDE_STAGING_BANNER: process.env.NEXT_PUBLIC_HIDE_STAGING_BANNER });
  return (
    <div className="auth-root auth-console" data-auth="console">
      <SkipLink />
      <div className="auth-console-bg" aria-hidden="true" />
      <div className="auth-console-wrap">
        <header className="auth-console-top">
          <div className="auth-console-brand">
            <span className="mark" aria-hidden="true">
              <Leaf className="size-4" strokeWidth={1.8} />
            </span>
            <span>
              AgroSphere
              <small>Platform console</small>
            </span>
          </div>
          <StatusPill tone={env.tone} live mono>
            <span className="sr-only">Environment: </span>
            {env.label}
          </StatusPill>
        </header>

        <div className="auth-console-stage" style={wide ? { maxWidth: "70rem" } : undefined}>
          <div className="auth-frame au-rise" style={{ gridTemplateColumns: readout ? undefined : "minmax(0, 1fr)", maxWidth: readout ? undefined : "30rem", marginInline: readout ? undefined : "auto" }}>
            {readout && (
              <aside className="auth-frame__pane auth-frame__readout" aria-label="Security posture">
                <div className="relative">
                  <p className="auth-mono">Security posture</p>
                  <h2 className="mt-3 max-w-[16ch] text-[1.65rem] font-semibold leading-[1.15] tracking-[-0.03em]">The control plane for every store on AgroSphere.</h2>
                </div>
                <div className="auth-sec-list relative">
                  {POSTURE.map((p) => (
                    <div key={p.title} className="auth-sec-row">
                      <span className="ic">
                        <p.icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
                      </span>
                      <span>
                        <strong>{p.title}</strong>
                        <span className="au-sub">{p.sub}</span>
                      </span>
                      <StatusPill tone="ok">{p.status}</StatusPill>
                    </div>
                  ))}
                </div>
                <p className="auth-mono relative flex items-center justify-between">
                  <span>Restricted access</span>
                  <UtcClock />
                </p>
              </aside>
            )}
            <main id="main-content" tabIndex={-1} className="auth-frame__pane outline-none">
              {children}
            </main>
          </div>
        </div>

        <footer className="auth-console-foot" data-has-readout={readout ? "true" : "false"} aria-label="Session protections">
          <StatusPill tone="ok">Encrypted session</StatusPill>
          <StatusPill tone="ok">MFA required</StatusPill>
          <StatusPill tone="ok">Audit-logged</StatusPill>
        </footer>
      </div>
    </div>
  );
}
