"use client";

import { useState } from "react";
import { Eyebrow } from "@/components/marketing/ui";
import { Reveal } from "@/components/marketing/motion";
import Link from "next/link";
import { Container } from "@/components/shared/Container";
import { KeyRound, Copy, Check, ArrowRight, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { DEMO_PASSWORD as DEMO_PASSWORD_PUBLISHED, DEMO_CUSTOMER_EMAIL, DEMO_STAFF } from "@/lib/demo/constants";

// SRS 5.22's demo tenant subdomain — both this section's "browse as a farmer" link and the
// Hero's sub-headline/CTA links share this exact target, kept consistent across the page.
// Single source of truth shared with the provisioning script (lib/demo): the published credentials can never drift from the seeded ones.
// The OWNER account is deliberately NOT published: on a production deployment its password is a secret (F-811), so the published pair would fail.
// The tenant-admin staff account uses the published password in every environment, so what this card shows always signs in.
const DEMO_EMAIL = DEMO_STAFF.find((s) => s.key === "admin")!.email;
const DEMO_PASSWORD = DEMO_PASSWORD_PUBLISHED;

function CopyButton({ label, copied, onCopy }: { label: string; copied: boolean; onCopy: () => void }) {
  return (
    <button
      type="button"
      onClick={onCopy}
      aria-label={`Copy ${label} to clipboard`}
      className={cn(
        "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-200 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        copied ? "bg-secondary/15 font-semibold text-primary-ink" : "border border-border/50 bg-background/80 text-muted-foreground shadow-xs hover:bg-background hover:text-foreground"
      )}
    >
      {copied ? (<><Check className="size-3.5 text-primary-ink" aria-hidden="true" /><span>Copied!</span></>) : (<><Copy className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">Copy</span></>)}
    </button>
  );
}

export function TrustSection({ body, demoUrl = "https://demo.agrosphere.com" }: { body?: string | null | undefined; demoUrl?: string } = {}) {
  const DEMO_STOREFRONT_URL = demoUrl;
  const DEMO_DASHBOARD_LOGIN_URL = `${demoUrl}/dashboard/login`;
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopy = (text: string, field: string) => {
    // Clipboard can be unavailable (insecure context, denied permission): never claim "Copied" then; the value stays selectable (select-all).
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => { setCopiedField(field); setTimeout(() => setCopiedField(null), 2000); },
        () => toast.error("Could not copy. Select the text and copy it manually."),
      );
    } else {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  };

  return (
    <section className="relative overflow-hidden py-28 lg:py-32">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-agriculture-pattern opacity-[0.06] [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      {/* Background radial ambient lights */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[500px] w-full max-w-[650px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-tr from-secondary/10 via-secondary/10 to-transparent blur-[120px]" />
      <div className="pointer-events-none absolute right-1/4 top-1/3 -z-10 h-72 w-72 rounded-full bg-accent/8 blur-[90px]" />

      <Container className="flex flex-col items-center text-center">
        <Eyebrow>Transparent evaluation</Eyebrow>

        <h2 className="font-display mt-4 text-4xl font-semibold leading-[1.1] tracking-[-0.015em] sm:text-5xl text-foreground">
          Full platform access. Real credentials.
        </h2>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          No gated demo forms or scheduled sales pitches. Log in directly and test the live inventory, ordering, and ledger systems yourself.
        </p>

        {/* Ultra-Premium Glassmorphic Credentials Card */}
        <Reveal from="scale" className="relative mt-12 w-full max-w-lg text-left">
          {/* Copy confirmation for assistive tech (the visible "Copied!" label is inside the button). */}
          <p className="sr-only" role="status" aria-live="polite">{copiedField ? `${copiedField === "email" ? "Email" : "Password"} copied to clipboard` : ""}</p>
          {/* Subtle multi-color gradient border glow */}
          <div className="pointer-events-none absolute -inset-0.5 rounded-3xl bg-gradient-to-r from-secondary/30 via-secondary/40 to-accent/30 opacity-75 blur-md transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-300 group-hover:opacity-100" />

          <div className="relative overflow-hidden rounded-2xl border border-foreground/10 dark:border-white/10 bg-card/95 p-6 sm:p-8 shadow-2xl backdrop-blur-2xl">
            {/* Top Chrome / Header */}
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-lg bg-brand-action/15 text-primary-ink">
                  <KeyRound className="size-4.5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-heading text-sm font-bold tracking-tight text-foreground">
                    Public demo sandbox
                  </h3>
                  <p className="text-xs text-muted-foreground">Pre-configured with a real catalogue &amp; orders</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 rounded-full border border-secondary/30 bg-secondary/10 px-2.5 py-1 text-xs font-semibold text-primary-ink">
                <span className="relative flex size-2" aria-hidden="true">
                  <span className="absolute inline-flex size-full animate-ping motion-reduce:animate-none rounded-full bg-secondary opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-secondary" />
                </span>
                <span>Open access</span>
              </div>
            </div>

            {/* Credential rows with one-click copy */}
            <div className="mt-5 space-y-3">
              {/* Email Row */}
              <div className="group/field relative flex items-center justify-between rounded-xl border border-border/60 bg-muted/40 p-3 sm:px-4 transition-colors hover:border-secondary/40 hover:bg-muted/70">
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Username / Email
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-semibold text-foreground select-all truncate block">
                    {DEMO_EMAIL}
                  </span>
                </div>

                <CopyButton label="email" copied={copiedField === "email"} onCopy={() => handleCopy(DEMO_EMAIL, "email")} />
              </div>

              {/* Password Row */}
              <div className="group/field relative flex items-center justify-between rounded-xl border border-border/60 bg-muted/40 p-3 sm:px-4 transition-colors hover:border-secondary/40 hover:bg-muted/70">
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Sandbox password
                  </span>
                  <span className="font-mono text-xs sm:text-sm font-semibold text-foreground select-all truncate block">
                    {DEMO_PASSWORD}
                  </span>
                </div>

                <CopyButton label="password" copied={copiedField === "password"} onCopy={() => handleCopy(DEMO_PASSWORD, "password")} />
              </div>
            </div>

            {/* Optional body / context notes from CMS */}
            {body && !body.includes("{{DEMO_PASSWORD}}") && (
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{body}</p>
            )}

            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Shopper view: sign in on the storefront as <span className="font-mono text-foreground">{DEMO_CUSTOMER_EMAIL}</span> with the same password to see order history and a wishlist.
            </p>

            {/* Primary Action Button */}
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <Link
                href={DEMO_DASHBOARD_LOGIN_URL}
                className="group inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-action px-5 py-3 text-sm font-semibold text-white shadow-md shadow-primary/20 outline-none hover:bg-brand-action-hover mk-cta focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span>Launch dashboard login</span>
                <ArrowRight className="size-4 transition-transform duration-200 motion-reduce:transition-none group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link
                href={DEMO_STOREFRONT_URL}
                className="inline-flex items-center justify-center rounded-xl border border-border/80 bg-background/80 px-4 py-3 text-xs sm:text-sm font-medium text-foreground min-h-11 outline-none transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-200 hover:bg-muted/80 hover:scale-[1.02] motion-reduce:transform-none motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Browse the storefront
              </Link>
            </div>

            {/* Bottom micro trust cues */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-primary-ink" aria-hidden="true" />
                <span>Isolated multi-tenant sandbox</span>
              </div>
              <div className="flex items-center gap-1">
                <Sparkles className="size-3 text-warning-ink" aria-hidden="true" />
                <span>Auto-resets daily</span>
              </div>
            </div>
          </div>
        </Reveal>

        <Link
          href={DEMO_STOREFRONT_URL}
          className="group mt-7 inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 font-medium text-foreground/80 transition-colors hover:text-foreground"
        >
          <span>Or just browse as a farmer would, no login needed</span>
          <span className="transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none text-primary-ink" aria-hidden="true">→</span>
        </Link>
      </Container>
    </section>
  );
}
