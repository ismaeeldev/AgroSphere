"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "@/lib/toast";
import { CheckCircle2, ShieldCheck, TriangleAlert } from "lucide-react";
import { Turnstile } from "@marsidev/react-turnstile";
import { TOAST_DURATION, rateLimitMessage } from "@/lib/toasts";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/FormField";
import { EmptyState } from "@/components/shared/EmptyState";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/** The topic prefix ("[Demo request] ") must leave room under the API's 2000-character message cap. */
const MAX_USER_MESSAGE = 1980;

// Basic length/format validation matching the "same rigor" SRS 1.6 points to from SRS 3.3.2 —
// reasonable bounds, not an unconstrained free-text field anywhere.
export const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100),
  company: z.string().trim().max(150).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email address").max(200),
  message: z.string().trim().min(10, "Tell us a bit more (at least 10 characters)").max(MAX_USER_MESSAGE, "Please keep your message under 1,980 characters"),
});
type ContactFields = z.infer<typeof contactSchema>;

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export function ContactForm({ topic, messagePlaceholder, submitLabel = "Send message" }: { topic?: string; messagePlaceholder?: string; submitLabel?: string } = {}) {
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [captchaFailed, setCaptchaFailed] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const form = useForm<ContactFields>({
    resolver: zodResolver(contactSchema),
    defaultValues: { name: "", company: "", email: "", message: "" },
  });

  // A Turnstile token is single-use: after a failed submit the consumed token must be discarded and
  // the widget re-challenged, or the retry is rejected as a duplicate/invalid captcha.
  function resetCaptcha() {
    setTurnstileToken(null);
    setCaptchaFailed(false);
    setCaptchaNonce((n) => n + 1); // remount the widget for a fresh challenge
  }

  async function onSubmit(values: ContactFields) {
    if (!turnstileToken || submitting) return;
    setSubmitting(true);
    setSendError(null);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, message: topic ? `[${topic}] ${values.message}` : values.message, turnstileToken }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        const msg = res.status === 429 ? rateLimitMessage(body, apiError.message, res.headers.get("Retry-After")) : apiError.message;
        toast.error(msg, { duration: TOAST_DURATION.error });
        setSendError(msg);
        resetCaptcha();
        setSubmitting(false);
        return;
      }
      toast.success("Message sent", { duration: TOAST_DURATION.success });
      setDone(true);
    } catch {
      const msg = "Couldn't send your message. Check your connection and try again.";
      toast.error(msg, { duration: TOAST_DURATION.error });
      setSendError(msg);
      resetCaptcha();
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      // animate-in: a restrained fade+scale-up on the confirmation swap, matching the
      // tw-animate-css vocabulary already used on Home (Hero/Trust/PricingTeaser) — without it,
      // the form content was replaced by this state with a jarring instant pop. Already covered
      // by the project's global prefers-reduced-motion CSS guard, no extra check needed.
      <Card className="flex w-full animate-in flex-col justify-center fade-in zoom-in-95 p-8 duration-500" role="status">
        <EmptyState
          icon={CheckCircle2}
          title="Message sent"
          description="Thanks for reaching out. A member of our team will reply to your email, usually within 1 business day."
        />
        <div className="mt-2 text-center">
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-medium text-primary-ink underline-offset-4 hover:underline">Back to the home page</Link>
        </div>
      </Card>
    );
  }

  return (
    <Card className="w-full rounded-2xl border border-border/80 bg-card/70 p-6 shadow-2xs backdrop-blur-xs sm:p-8">
      <FormProvider {...form}>
        <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <FormField name="name" label="Name" required>
            <Input id="name" autoComplete="name" {...form.register("name")} className="rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background" />
          </FormField>

          <FormField name="company" label="Company">
            <Input id="company" autoComplete="organization" {...form.register("company")} className="rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background" />
          </FormField>

          <FormField name="email" label="Email" required>
            <Input id="email" type="email" autoComplete="email" inputMode="email" autoCapitalize="off" spellCheck={false} {...form.register("email")} className="rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background" />
          </FormField>

          <FormField name="message" label="Message" required>
            <Textarea id="message" rows={5} placeholder={messagePlaceholder} {...form.register("message")} className="min-h-36 rounded-xl border-border/80 bg-background/80 shadow-2xs transition-colors focus:bg-background" />
          </FormField>

          {/* CLS: the Cloudflare widget iframe (65px tall) mounts asynchronously; reserve its box so the footer never jumps. */}
          <div className="h-[65px] overflow-hidden">
            <Turnstile
              key={captchaNonce}
              siteKey={TURNSTILE_SITE_KEY}
              options={{ theme: "auto" }}
              onSuccess={(token) => { setCaptchaFailed(false); setTurnstileToken(token); }}
              onError={() => { setTurnstileToken(null); setCaptchaFailed(true); }}
              onExpire={() => setTurnstileToken(null)}
            />
          </div>

          <Button
            type="submit"
            variant="marketing-cta"
            disabled={!turnstileToken || submitting}
            aria-describedby={!turnstileToken && !submitting ? "contact-verify-hint" : undefined}
            className={cn(
              "mk-cta h-12 w-full rounded-full text-base active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none",
              (!turnstileToken || submitting) && "cursor-not-allowed opacity-50"
            )}
          >
            {submitting ? (
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent motion-reduce:animate-none" />
                Sending…
              </span>
            ) : (
              submitLabel
            )}
          </Button>
          {sendError && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{sendError} Your message is still here.</span>
            </p>
          )}
          {/* CLS: fixed two-line slot; the hint text swaps (wait / failed / verified) without moving the footer. */}
          <div className="h-12 overflow-hidden">
            {!turnstileToken && !submitting && (
              <p id="contact-verify-hint" role={captchaFailed ? "alert" : undefined} className={cn("text-center text-xs", captchaFailed ? "text-destructive" : "text-muted-foreground")}>
                {captchaFailed ? "The verification could not load. Refresh the page and try again." : "Complete the verification above to send your message."}
              </p>
            )}
          </div>
          <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            <span>We only use your details to reply. See our <Link href="/privacy" className="font-medium text-primary-ink underline underline-offset-2">Privacy Policy</Link>.</span>
          </p>
        </form>
      </FormProvider>
    </Card>
  );
}

// Right column — supporting trust content, not decorative filler. Exported separately so the
// page composes both columns at the grid level per the UI Reference's exact layout.
export function ContactTrustPanel({ demoUrl = "https://demo.agrosphere.com" }: { demoUrl?: string }) {
  return (
    // shadow-xl: the glass-panel treatment (ThemeGuideline.md Section 2.4) read flat without any
    // elevation cue next to the Card-based form column, which has its own default shadow — adding
    // a matching shadow here balances the two columns' visual weight instead of one looking
    // "lighter" than the other for no intentional reason.
    <div className="relative isolate flex flex-col overflow-hidden rounded-3xl bg-gradient-to-br from-primary-glass via-primary to-brand-action p-8 text-primary-foreground shadow-[0_40px_80px_-35px_rgba(15,61,28,0.7)] sm:p-10">
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 -z-10 size-64 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.18),transparent)]" />
      <h2 className="font-display text-3xl font-semibold tracking-[-0.02em] text-primary-foreground">Prefer to talk it through first?</h2>
      <p className="mt-4 text-primary-foreground/85">
        If you&apos;re evaluating AgroSphere for a larger operation, or considering the Business
        tier, a short conversation can save you a lot of back-and-forth. We&apos;ll walk through
        your specific setup and answer the questions a pricing page can&apos;t.
      </p>
      <p className="mt-6 mb-8 inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm text-primary-foreground/90 ring-1 ring-white/15"><span aria-hidden="true" className="size-1.5 rounded-full bg-primary-foreground" />
        We typically respond within 1 business day.
      </p>

      <ul className="mb-8 grid gap-4">
        {[
          ["Plan fit", "Which tier suits your catalogue size, team and farmers."],
          ["Setup", "How the application, review and first-order steps work for you."],
          ["A live walkthrough", "We click through the demo store and dashboard with you."],
        ].map(([t, d], i) => (
          <li key={t} className="flex gap-4">
            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-semibold ring-1 ring-white/20">{i + 1}</span>
            <span className="text-sm leading-relaxed text-primary-foreground/85"><b className="block text-base font-semibold text-primary-foreground">{t}</b>{d}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto flex flex-col gap-1 border-t border-white/20 pt-6">
        <Link
          href={demoUrl}
          className="group inline-flex min-h-11 items-center gap-1 text-sm font-medium rounded-sm text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground"
        >
          <span className="mk-link">Or skip the wait and explore the live demo</span>
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span>
        </Link>
        <Link
          href="/security"
          className="group inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-primary-foreground/85 outline-none hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-primary-foreground"
        >
          <span className="mk-link">See our Security &amp; Trust page</span>
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span>
        </Link>
      </div>
    </div>
  );
}
