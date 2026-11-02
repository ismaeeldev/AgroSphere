"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import { Turnstile } from "@marsidev/react-turnstile";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/FormField";
import { EmptyState } from "@/components/shared/EmptyState";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

// Basic length/format validation matching the "same rigor" SRS 1.6 points to from SRS 3.3.2 —
// reasonable bounds, not an unconstrained free-text field anywhere.
const contactSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100),
  company: z.string().trim().max(150).optional().or(z.literal("")),
  email: z.string().trim().email("Enter a valid email address").max(200),
  message: z.string().trim().min(10, "Tell us a bit more (at least 10 characters)").max(2000),
});
type ContactFields = z.infer<typeof contactSchema>;

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

export function ContactForm() {
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const form = useForm<ContactFields>({
    resolver: zodResolver(contactSchema),
    defaultValues: { name: "", company: "", email: "", message: "" },
  });

  async function onSubmit(values: ContactFields) {
    if (!turnstileToken) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, turnstileToken }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiError = parseApiError(body);
        toast.error(apiError.message);
        setSubmitting(false);
        return;
      }
      toast.success("Message sent");
      setDone(true);
    } catch {
      toast.error("Something went wrong on our end — this has been reported.");
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      // animate-in: a restrained fade+scale-up on the confirmation swap, matching the
      // tw-animate-css vocabulary already used on Home (Hero/Trust/PricingTeaser) — without it,
      // the form content was replaced by this state with a jarring instant pop. Already covered
      // by the project's global prefers-reduced-motion CSS guard, no extra check needed.
      <Card className="max-w-lg animate-in fade-in zoom-in-95 p-8 duration-500">
        <EmptyState
          icon={CheckCircle2}
          title="Message sent"
          description="Thanks for reaching out — a member of our team will reply to your email soon."
        />
      </Card>
    );
  }

  return (
    <Card className="max-w-lg p-8">
      <FormProvider {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <FormField name="name" label="Name" required>
            <Input id="name" {...form.register("name")} />
          </FormField>

          <FormField name="company" label="Company">
            <Input id="company" {...form.register("company")} />
          </FormField>

          <FormField name="email" label="Email" required>
            <Input id="email" type="email" {...form.register("email")} />
          </FormField>

          <FormField name="message" label="Message" required>
            <Textarea id="message" rows={5} {...form.register("message")} />
          </FormField>

          <Turnstile
            siteKey={TURNSTILE_SITE_KEY}
            options={{ theme: "light" }}
            onSuccess={(token) => setTurnstileToken(token)}
            onExpire={() => setTurnstileToken(null)}
          />

          <Button
            type="submit"
            variant="marketing-cta"
            disabled={!turnstileToken || submitting}
            className={cn(
              "w-full transition-transform duration-200",
              (!turnstileToken || submitting) ? "cursor-not-allowed opacity-50" : "hover:scale-[1.02]"
            )}
          >
            {submitting ? (
              <span className="flex items-center gap-2">
                <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
                Sending...
              </span>
            ) : (
              "Send Message"
            )}
          </Button>
        </form>
      </FormProvider>
    </Card>
  );
}

// Right column — supporting trust content, not decorative filler. Exported separately so the
// page composes both columns at the grid level per the UI Reference's exact layout.
export function ContactTrustPanel() {
  return (
    // shadow-xl: the glass-panel treatment (ThemeGuideline.md Section 2.4) read flat without any
    // elevation cue next to the Card-based form column, which has its own default shadow — adding
    // a matching shadow here balances the two columns' visual weight instead of one looking
    // "lighter" than the other for no intentional reason.
    <div className="rounded-3xl border border-white/40 bg-white/70 p-8 shadow-xl backdrop-blur-xl">
      <h2 className="text-2xl font-bold tracking-tight">Prefer to talk it through first?</h2>
      <p className="mt-4 text-muted-foreground">
        If you&apos;re evaluating AgroSphere for a larger operation, or considering the Business
        tier, a short conversation can save you a lot of back-and-forth. We&apos;ll walk through
        your specific setup and answer the questions a pricing page can&apos;t.
      </p>
      <p className="mt-4 text-sm text-muted-foreground">
        We typically respond within 1 business day.
      </p>

      <div className="mt-8 flex flex-col gap-3 border-t pt-6">
        <Link
          href="https://demo.agrosphere.com"
          className="group inline-flex items-center gap-1 text-sm font-medium text-secondary hover:underline"
        >
          Or skip the wait and explore the live demo
          <span className="transition-transform group-hover:translate-x-1">→</span>
        </Link>
        <Link
          href="/security"
          className="group inline-flex items-center gap-1 text-sm font-medium text-foreground/80 hover:text-foreground"
        >
          See our Security &amp; Trust page
          <span className="transition-transform group-hover:translate-x-1">→</span>
        </Link>
      </div>
    </div>
  );
}
