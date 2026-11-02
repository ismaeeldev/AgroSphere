"use client";

// Minimal Super Admin login page — NOT part of Module 5.1's own spec (which assumes this page
// already exists from Module 3's auth work), but no UI page was ever built for the real
// cookie-based platform-auth system (only app/api/platform-auth/credentials-login/route.ts
// exists). Built now as a genuine, hard blocker: without a real login page, Module 5.1's entire
// MFA-gate flow is untestable end-to-end through the browser. Kept deliberately minimal/plain —
// Vercel-register per ThemeGuideline.md Section 8.5/9.2, not the Marketing Site's auth-visual
// treatment (components/storefront/auth/AuthVisual.tsx is a different, legacy Module 1 auth
// system this page does not reuse).
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Loader2 } from "lucide-react";

export default function SuperAdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/platform-auth/credentials-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? "Invalid credentials.");
        return;
      }
      // CRITICAL bug found during Module 5.1's live MFA-gate verification (two real, compounding
      // issues in sequence — do not "fix" this back to router.push alone):
      //
      // 1. router.push() + router.refresh() back-to-back raced Next's App Router navigation —
      //    refresh() re-fetched the CURRENT (pre-navigation) route's RSC payload, which could
      //    resolve after push() had already started navigating and strand the user back on
      //    /login even though the session cookie was correctly set.
      //
      // 2. Removing refresh() and keeping router.push() ALONE then exposed a far worse bug: a
      //    genuine cross-session security hole. /super-admin is a dynamic, per-session route (it
      //    reads cookies via guardSuperAdminRoute), but router.push()'s client-side navigation
      //    reads from Next's client Router Cache, which is NOT session-aware — the first
      //    successful render of /super-admin (as one account) got served via that cache to EVERY
      //    subsequent client-side navigation to /super-admin for the rest of the session, even a
      //    DIFFERENT account with mfaEnabled:false that should have been hard-redirected to
      //    /super-admin/mfa-setup. Confirmed directly: a brand-new, never-before-seen
      //    platform_staff account with mfaEnabled:false reached the real dashboard shell with a
      //    200, completely bypassing the MFA gate — a true auth bypass, not a UX nuisance.
      //
      // The only fix that avoids both failure modes on a post-LOGIN transition specifically is a
      // hard, full-page navigation — it always hits the server fresh, with zero client-side RSC
      // caching in the path. A login redirect is exactly the one navigation where this is
      // correct, not wasteful: login already incurred a full network round-trip, and caching
      // across an auth-state change is never safe for a route whose rendered content legitimately
      // differs by session.
      window.location.href = "/super-admin";
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-background p-4 sm:p-6">
      {/* Dynamic ambient lights & atmospheric radial mesh matching platform console branding */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[640px] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 overflow-hidden">
        <div className="absolute top-1/4 left-1/3 h-96 w-96 rounded-full bg-secondary/15 blur-[120px]" />
        <div className="absolute bottom-1/4 right-1/3 h-96 w-96 rounded-full bg-emerald-500/10 blur-[130px]" />
        <div className="absolute inset-0 bg-agriculture-pattern opacity-40" />
      </div>

      <div className="w-full max-w-md animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="relative overflow-hidden rounded-2xl border border-black/10 dark:border-white/10 bg-card/90 p-8 shadow-2xl shadow-emerald-950/10 backdrop-blur-xl">
          {/* Top Brand Accent */}
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-3.5 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2E7D32] to-emerald-600 shadow-lg shadow-emerald-900/25 ring-1 ring-white/20">
              <svg
                className="size-6 text-white"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
              </svg>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-secondary/30 bg-secondary/10 px-3 py-1 text-[11px] font-bold tracking-wider uppercase text-secondary">
              <span className="size-1.5 rounded-full bg-secondary animate-pulse" />
              <span>Platform Console</span>
            </div>
            <h1 className="font-heading mt-3 text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
              Super Admin Sign In
            </h1>
            <p className="mt-1.5 text-xs text-muted-foreground sm:text-sm">
              Enter your credentials to access the central platform control plane.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Account Email
              </Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
                required
                placeholder="admin@agrosphere.com"
                className="h-11 rounded-xl border-border/80 bg-background/80 px-3.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-secondary/50 focus-visible:border-secondary"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Password
              </Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••••••"
                className="h-11 rounded-xl border-border/80 bg-background/80 px-3.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-secondary/50 focus-visible:border-secondary"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive animate-in fade-in">
                <span className="size-1.5 shrink-0 rounded-full bg-destructive" />
                <span>{error}</span>
              </div>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="mt-2 h-11 w-full rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-md transition-all duration-200 hover:bg-primary/90 active:scale-[0.99] disabled:opacity-70 cursor-pointer"
            >
              {submitting ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  <span>Verifying credentials...</span>
                </span>
              ) : (
                "Authenticate & Continue →"
              )}
            </Button>
          </form>

          {/* Micro trust cues */}
          <div className="mt-6 border-t border-border/60 pt-4 text-center">
            <p className="text-[11px] text-muted-foreground">
              Encrypted session · Mandatory TOTP MFA enforced
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
