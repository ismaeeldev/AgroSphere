"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/error-reporting";

// Module 14.2 - last-resort boundary for root-layout failures. Replaces the root layout, so it
// renders its own <html><body> and assumes NOTHING (no tenant theme, no fonts, no providers, no
// Tailwind tokens guaranteed): minimal inline styles with fixed, AA-contrast colours.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportError(error, { source: "client", digest: error.digest, route: typeof window !== "undefined" ? window.location.pathname : undefined });
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#ffffff", color: "#171717" }}>
        <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, textAlign: "center" }}>
          {/* role=alert lives on the inner block so the <main> landmark is kept. */}
          <div role="alert" aria-live="assertive" style={{ maxWidth: 420 }}>
            <h1 style={{ fontSize: 24, margin: "0 0 12px" }}>Something went wrong</h1>
            <p style={{ color: "#52525b", margin: "0 0 20px", lineHeight: 1.5 }}>
              The page could not be displayed. This has been reported. Please try again.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{ minHeight: 44, minWidth: 44, padding: "0 24px", fontSize: 16, borderRadius: 8, border: 0, background: "#1f5f3a", color: "#ffffff", cursor: "pointer" }}
            >
              Try again
            </button>
            {error.digest ? (
              <p style={{ color: "#52525b", fontSize: 12, marginTop: 16 }}>
                Reference: <code>{error.digest}</code>
              </p>
            ) : null}
          </div>
        </main>
      </body>
    </html>
  );
}
