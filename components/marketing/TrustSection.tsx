"use client";

import { useState } from "react";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { KeyRound, Copy, Check, ArrowRight, ShieldCheck, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

// SRS 5.22's demo tenant subdomain — both this section's "browse as a farmer" link and the
// Hero's sub-headline/CTA links share this exact target, kept consistent across the page.
const DEMO_STOREFRONT_URL = "https://demo.agrosphere.com";
const DEMO_DASHBOARD_LOGIN_URL = "https://demo.agrosphere.com/login";
const DEMO_EMAIL = "demo@agrosphere.com";
const DEMO_PASSWORD = "AgroDemo2026!Secure";

export function TrustSection({ body }: { body?: string | null | undefined } = {}) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopy = (text: string, field: string) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    }
  };

  return (
    <section className="relative overflow-hidden py-28 lg:py-32">
      {/* Background radial ambient lights */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[500px] w-[650px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-tr from-secondary/10 via-secondary/10 to-transparent blur-[120px]" />
      <div className="pointer-events-none absolute right-1/4 top-1/3 -z-10 h-72 w-72 rounded-full bg-accent/8 blur-[90px]" />

      <Container className="flex animate-in fade-in slide-in-from-bottom-4 flex-col items-center text-center duration-700">
        <div className="inline-flex items-center gap-2 rounded-full border border-secondary/30 bg-secondary/10 px-4 py-1.5 text-xs font-semibold tracking-wide uppercase text-secondary shadow-xs">
          <span className="size-1.5 rounded-full bg-secondary animate-pulse" />
          <span>Transparent Evaluation</span>
        </div>

        <h2 className="font-heading mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
          Full platform access. Real credentials.
        </h2>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          No gated demo forms or scheduled sales pitches. Log in directly and test the live inventory, ordering, and ledger systems yourself.
        </p>

        {/* Ultra-Premium Glassmorphic Credentials Card */}
        <div className="relative mt-12 w-full max-w-lg text-left">
          {/* Subtle multi-color gradient border glow */}
          <div className="pointer-events-none absolute -inset-0.5 rounded-3xl bg-gradient-to-r from-secondary/30 via-secondary/40 to-teal-500/30 opacity-75 blur-md transition-all duration-300 group-hover:opacity-100" />

          <div className="relative overflow-hidden rounded-2xl border border-foreground/10 dark:border-white/10 bg-card/95 p-6 sm:p-8 shadow-2xl backdrop-blur-2xl">
            {/* Top Chrome / Header */}
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-secondary/15 text-secondary">
                  <KeyRound className="size-4.5" />
                </div>
                <div>
                  <h3 className="font-heading text-sm font-bold tracking-tight text-foreground">
                    Public Demo Sandbox
                  </h3>
                  <p className="text-[11px] text-muted-foreground">Pre-configured with Bayer catalog &amp; orders</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 rounded-full border border-secondary/30 bg-secondary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-secondary opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-secondary" />
                </span>
                <span>Active 24/7</span>
              </div>
            </div>

            {/* Credential rows with one-click copy */}
            <div className="mt-5 space-y-3">
              {/* Email Row */}
              <div className="group/field relative flex items-center justify-between rounded-xl border border-border/60 bg-muted/40 p-3 sm:px-4 transition-colors hover:border-secondary/40 hover:bg-muted/70">
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Username / Email
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-semibold text-foreground select-all truncate block">
                    {DEMO_EMAIL}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(DEMO_EMAIL, "email")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all duration-200 cursor-pointer",
                    copiedField === "email"
                      ? "bg-secondary/15 text-primary font-semibold"
                      : "bg-background/80 text-muted-foreground hover:bg-background hover:text-foreground shadow-xs border border-border/50"
                  )}
                  title="Copy email to clipboard"
                >
                  {copiedField === "email" ? (
                    <>
                      <Check className="size-3.5 text-primary" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      <span className="hidden sm:inline">Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Password Row */}
              <div className="group/field relative flex items-center justify-between rounded-xl border border-border/60 bg-muted/40 p-3 sm:px-4 transition-colors hover:border-secondary/40 hover:bg-muted/70">
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Sandbox Password
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-semibold text-foreground select-all truncate block">
                    {DEMO_PASSWORD}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(DEMO_PASSWORD, "password")}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all duration-200 cursor-pointer",
                    copiedField === "password"
                      ? "bg-secondary/15 text-primary font-semibold"
                      : "bg-background/80 text-muted-foreground hover:bg-background hover:text-foreground shadow-xs border border-border/50"
                  )}
                  title="Copy password to clipboard"
                >
                  {copiedField === "password" ? (
                    <>
                      <Check className="size-3.5 text-primary" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      <span className="hidden sm:inline">Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Optional body / context notes from CMS */}
            {body && !body.includes("{{DEMO_PASSWORD}}") && (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{body}</p>
            )}

            {/* Primary Action Button */}
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <Link
                href={DEMO_DASHBOARD_LOGIN_URL}
                className="group inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#2E7D32] px-5 py-3 text-sm font-semibold text-white shadow-md shadow-primary/20 transition-all duration-200 hover:bg-[#256628] hover:scale-[1.02] active:scale-[0.98]"
              >
                <span>Launch Dashboard Login</span>
                <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-1" />
              </Link>
              <Link
                href={DEMO_STOREFRONT_URL}
                className="inline-flex items-center justify-center rounded-xl border border-border/80 bg-background/80 px-4 py-3 text-xs sm:text-sm font-medium text-foreground transition-all duration-200 hover:bg-muted/80 hover:scale-[1.02]"
              >
                Browse Storefront
              </Link>
            </div>

            {/* Bottom micro trust cues */}
            <div className="mt-4 flex items-center justify-between border-t border-border/50 pt-3 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-secondary" />
                <span>Isolated multi-tenant sandbox</span>
              </div>
              <div className="flex items-center gap-1">
                <Sparkles className="size-3 text-amber-500" />
                <span>Auto-resets daily</span>
              </div>
            </div>
          </div>
        </div>

        <Link
          href={DEMO_STOREFRONT_URL}
          className="group mt-7 inline-flex items-center gap-1.5 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
        >
          <span>Or just browse as a farmer would — no login needed</span>
          <span className="transition-transform duration-200 group-hover:translate-x-1 text-secondary">→</span>
        </Link>
      </Container>
    </section>
  );
}
