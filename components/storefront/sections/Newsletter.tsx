"use client";

import { useId, useRef, useState } from "react";
import { Container } from "@/components/shared/Container";
import { Reveal } from "@/components/shared/Reveal";
import { ArrowRight, CheckCircle2, Leaf, Loader2, MailCheck } from "lucide-react";
import Image from "next/image";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import { consentTextFor } from "@/lib/newsletter/shared";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableItem } from "@/components/storefront/edit/Editable";

type Phase = "form" | "sending" | "sent";

// SF3: the real newsletter sign-up (double opt-in). POST /api/storefront/newsletter answers identically for every address, so
// the success state says "check your inbox", never "you are subscribed". Consent text is shown and stored with the row.
export function Newsletter({ content, edit }: { content: ResolvedSection<"newsletter">; edit?: SectionEdit }) {
  const { name } = useStoreBrand();
  const uid = useId();
  const { headline, subheadline, body } = content;
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("form");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const honey = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (phase === "sending") return;
    if (!consent) {
      setError("Please tick the box to agree to receive emails.");
      return;
    }
    setError(null);
    setPhase("sending");
    try {
      const res = await fetch("/api/storefront/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, consent: true, website: honey.current?.value ?? "" }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setMessage(data?.message ?? "Check your inbox to confirm.");
        setPhase("sent");
      } else {
        setError(res.status === 429 ? "Too many attempts. Please try again in a few minutes." : (data?.message ?? "Something went wrong. Please try again."));
        setPhase("form");
      }
    } catch {
      setError("We could not reach the store. Check your connection and try again.");
      setPhase("form");
    }
  }

  return (
    <section id="newsletter" className="bg-background px-3 py-10 sm:px-6">
      <Container className="p-0">
        <Reveal className="relative isolate overflow-hidden rounded-[2.2rem] bg-primary-glass px-6 py-10 sm:px-12 sm:py-14 shadow-[0_30px_70px_-30px_rgba(17,59,19,0.7)]">
          <div className="absolute inset-0 -z-10 opacity-45">
            <Image src="/images/storefront/hero-sprayers.webp" alt="" fill sizes="(min-width:1280px) 1200px, 100vw" className="object-cover" />
          </div>
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-primary-glass via-primary-glass/85 to-primary/40" />

          <div className="flex flex-col items-center justify-between gap-8 lg:flex-row">
            <div className="flex items-center gap-4 text-white">
              <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
                <Leaf className="size-7" />
              </span>
              <div>
                <EditableText as="h2" edit={edit} field="headline" className="text-2xl font-black tracking-tight text-white sm:text-4xl">{headline || "Stay Updated"}</EditableText>
                <EditableText as="p" edit={edit} field="subheadline" className="mt-0.5 text-sm font-medium text-white sm:text-base">{subheadline || "Get the latest updates, offers and farming tips."}</EditableText>
              </div>
            </div>

            {/* SF-C: both states live in ONE grid cell, so the section height is max(form, sent) and never swaps on submit (CLS). The inactive one is invisible + inert. */}
            <div className="grid w-full max-w-md" aria-live="polite">
              <>
                  <div
                    key="sent"
                    inert={phase !== "sent"}
                    className={`flex items-start gap-3 self-start rounded-2xl bg-card/95 p-5 text-foreground shadow-lg transition-opacity duration-200 [grid-area:1/1] ${phase === "sent" ? "opacity-100" : "invisible opacity-0"}`}
                    data-testid={phase === "sent" ? "newsletter-sent" : undefined}
                  >
                    <MailCheck className="mt-0.5 size-6 shrink-0 text-primary-ink" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Check your inbox</p>
                      <p className="mt-1 text-sm text-muted-foreground">{message}</p>
                    </div>
                  </div>
                  <form
                    key="form"
                    onSubmit={submit}
                    noValidate
                    inert={phase === "sent"}
                    className={`flex flex-col gap-3 transition-opacity duration-200 [grid-area:1/1] ${phase === "sent" ? "invisible opacity-0" : "opacity-100"}`}
                  >
                    <div className="relative flex items-center">
                      <label htmlFor={`${uid}-email`} className="sr-only">{body.placeholder || "Your email address"}</label>
                      <input
                        id={`${uid}-email`}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        maxLength={254}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={body.placeholder || "Your email address"}
                        {...attrsFor(edit, "placeholder")}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? `${uid}-err` : `${uid}-consent`}
                        className="h-14 w-full rounded-full border-0 bg-card/95 pl-6 pr-36 text-sm text-foreground shadow-inner outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-white sm:pr-44"
                      />
                      <button
                        type="submit"
                        disabled={phase === "sending"}
                        className="btn-shimmer absolute right-1.5 inline-flex h-11 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground shadow-md outline-none transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-white active:scale-95 disabled:opacity-80 motion-reduce:transform-none sm:px-6"
                      >
                        {phase === "sending" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
                        <EditableText edit={edit} field="buttonLabel">{body.buttonLabel || "Subscribe"}</EditableText>
                        {phase !== "sending" && <ArrowRight className="size-3.5" aria-hidden="true" />}
                      </button>
                    </div>
                    {/* Honeypot: hidden from people and assistive tech, bots fill it. */}
                    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                      <label>Website<input ref={honey} type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
                    </div>
                    <label id={`${uid}-consent`} className="flex min-h-11 cursor-pointer items-start gap-3 text-left text-xs text-white">
                      <input
                        type="checkbox"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-[var(--primary)]"
                      />
                      <span>{consentTextFor(name)}</span>
                    </label>
                    <p id={`${uid}-err`} role="alert" className="min-h-5 pl-1 text-sm font-medium text-white">
                      {error ? (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-black/35 px-2 py-1"><CheckCircle2 className="hidden" aria-hidden="true" />{error}</span>
                      ) : null}
                    </p>
                  </form>
              </>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
