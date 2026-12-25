"use client";

import { buildIncidentMessage } from "@/lib/support-inbox/incident";
import { buildQuoteMessage } from "@/lib/support-inbox/quote";
import { useState, useEffect, createElement } from "react";
import Link from "next/link";
import { CheckCircle2, Info, Leaf, Send, Sparkles } from "lucide-react";
import { StorefrontSelect } from "@/components/storefront/ui/StorefrontSelect";
import { Container } from "@/components/shared/Container";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Reveal } from "@/components/shared/Reveal";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import type { ResolvedSection } from "@/lib/storefront/home-content";
import { Highlighted } from "./Highlighted";
import { attrsFor, type SectionEdit } from "@/lib/cms/edit-lookup";
import { EditableText, EditableItem } from "@/components/storefront/edit/Editable";
import { getSectionIcon } from "./section-icons";


// Header copy, form title and detail cards come from the tenant's `home/contact` CMS row.
// The form posts to /api/storefront/contact-messages (the staff Customer Messages inbox). Only if that
// request cannot be made (network failure) and the store has a support email does it fall back to a mailto.
export function Contact({ content, supportEmail, edit }: { content: ResolvedSection<"contact">; supportEmail?: string | null; edit?: SectionEdit }) {
  const { headline, subheadline, body } = content;
  const { chatLive } = useStoreBrand();
  const [state, setState] = useState<"idle" | "sending" | "sent" | "mail" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [incident, setIncident] = useState(false); // F-1057
  const [quote, setQuote] = useState(false); // F-1016
  const [prefill, setPrefill] = useState({ product: "", quantity: "" });
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL once after hydration (cannot be read during render without a hydration mismatch)
    if (q.get("topic") === "quote") { setQuote(true); setPrefill({ product: (q.get("product") ?? "").slice(0, 120), quantity: (q.get("quantity") ?? "").slice(0, 8) }); }
  }, []);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const name = `${f.get("first") ?? ""} ${f.get("last") ?? ""}`.trim() || "A customer";
    const email = String(f.get("email") ?? "");
    const message = String(f.get("message") ?? "");
    const incidentBuilt = incident ? buildIncidentMessage({ product: f.get("product"), lot: f.get("lot"), message }) : null;
    const quoteBuilt = quote && !incident ? buildQuoteMessage({ product: f.get("product"), quantity: f.get("quantity"), message }) : null;
    const subject = incidentBuilt ? incidentBuilt.subject : quoteBuilt ? quoteBuilt.subject : `Enquiry from ${name}`;
    const bodyText = incidentBuilt ? incidentBuilt.body : quoteBuilt ? quoteBuilt.body : message;
    setState("sending");
    try {
      const res = await fetch("/api/storefront/contact-messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, subject, body: bodyText }),
      });
      if (res.ok) {
        form.reset();
        setIncident(false);
        setQuote(false);
        setState("sent");
        return;
      }
      const err = (await res.json().catch(() => null)) as { message?: string } | null;
      setErrorMsg(err?.message ?? "We could not send your message. Please try again.");
      setState("error");
    } catch {
      if (supportEmail) {
        window.location.href = `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${message}

${name}
${email}`)}`;
        setState("mail");
      } else {
        setErrorMsg("We could not send your message. Check your connection and try again.");
        setState("error");
      }
    }
  };

  return (
    <section id="contact" className="section-padding relative overflow-hidden bg-gradient-to-b from-background to-muted">
      <Container>
        <Reveal className="mx-auto mb-14 max-w-3xl text-center">
          {body.eyebrow && (
            <EditableText edit={edit} field="eyebrow" className="mb-3 inline-flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.16em] text-primary-ink">
              <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
              {body.eyebrow}
              <span className="h-px w-8 bg-primary/40" aria-hidden="true" />
            </EditableText>
          )}
          <EditableText as="h2" edit={edit} field="headline" className="mb-4 text-3xl font-extrabold tracking-tight text-foreground md:text-4xl lg:text-[2.6rem]">
            <Highlighted text={headline} highlight={body.highlight} attrs={attrsFor(edit, "highlight")} />
          </EditableText>
          {subheadline && <EditableText as="p" edit={edit} field="subheadline" className="mx-auto max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">{subheadline}</EditableText>}
        </Reveal>

        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 lg:grid-cols-12">
          <Reveal className="relative isolate flex flex-col overflow-hidden rounded-[2rem] bg-gradient-to-br from-primary-glass via-primary to-primary-mid p-8 text-white shadow-[0_30px_70px_-30px_rgba(17,59,19,0.7)] lg:col-span-5 md:p-10">
            <Leaf className="pointer-events-none absolute -bottom-10 -right-8 -z-10 h-72 w-72 -rotate-12 text-white/[0.07]" aria-hidden="true" />
            <div aria-hidden="true" className="animate-float-slow pointer-events-none absolute -left-16 -top-16 -z-10 h-56 w-56 rounded-full bg-secondary/30 blur-3xl" />
            <h3 className="mb-2 text-2xl font-extrabold tracking-tight">We&apos;re here to help</h3>
            <p className="mb-8 text-sm leading-relaxed text-white/75">Reach the team directly, or get an instant answer from the AI crop assistant.</p>
            <ul className="space-y-5">
              {body.details.map((info, i) => (
                <EditableItem as="li" edit={edit} field={`item:details:${i}`} key={i} className="group flex items-start gap-4">
                  <EditableText edit={edit} field={`list:details:${i}:icon`} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/12 ring-1 ring-white/20 transition-transform duration-300 group-hover:scale-110 group-hover:bg-white/20">
                    {createElement(getSectionIcon(info.icon, Info), { size: 22, "aria-hidden": true })}
                  </EditableText>
                  <span>
                    <EditableText edit={edit} field={`list:details:${i}:title`} className="block text-base font-bold">{info.title}</EditableText>
                    <EditableText edit={edit} field={`list:details:${i}:value`} className="mt-0.5 block text-sm leading-relaxed text-white/75">{info.value}</EditableText>
                  </span>
                </EditableItem>
              ))}
              {supportEmail && (
                <li className="flex items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/12 ring-1 ring-white/20"><Send size={22} aria-hidden="true" /></span>
                  <span>
                    <span className="block text-base font-bold">Email us</span>
                    <a href={`mailto:${supportEmail}`} className="mt-0.5 block text-sm text-white/80 underline-offset-4 hover:underline">{supportEmail}</a>
                  </span>
                </li>
              )}
            </ul>
            {chatLive && (
              <Link href="/chatbot" className="btn-shimmer mt-auto inline-flex h-12 w-fit items-center gap-2 self-start rounded-full bg-white px-6 text-sm font-semibold text-primary-ink shadow-lg transition-all duration-300 hover:scale-[1.04] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary" style={{ marginTop: "2rem" }}>
                <Sparkles className="animate-sparkle h-4 w-4" aria-hidden="true" />
                Ask the AI assistant
              </Link>
            )}
          </Reveal>

          <Reveal delay={0.08} className="rounded-[2rem] border border-border/70 bg-card p-7 shadow-[0_24px_60px_-36px_rgba(17,59,19,0.5)] md:p-10 lg:col-span-7">
            <EditableText as="h3" edit={edit} field="formTitle" className="mb-6 text-2xl font-extrabold tracking-tight text-foreground">{body.formTitle}</EditableText>
            <form className="space-y-5" onSubmit={onSubmit}>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="contact-first-name" className="text-sm font-semibold text-foreground">First name</label>
                  <Input id="contact-first-name" name="first" required autoComplete="given-name" placeholder="Your first name" className="h-12 rounded-xl border-border/60 bg-muted/50 transition-shadow focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--secondary)_25%,transparent)]" />
                </div>
                <div className="space-y-2">
                  <label htmlFor="contact-last-name" className="text-sm font-semibold text-foreground">Last name</label>
                  <Input id="contact-last-name" name="last" autoComplete="family-name" placeholder="Your last name" className="h-12 rounded-xl border-border/60 bg-muted/50 transition-shadow focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--secondary)_25%,transparent)]" />
                </div>
              </div>
              <div className="space-y-2">
                <label htmlFor="contact-email" className="text-sm font-semibold text-foreground">Email</label>
                <Input id="contact-email" name="email" type="email" required autoComplete="email" placeholder="you@example.com" className="h-12 rounded-xl border-border/60 bg-muted/50 transition-shadow focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--secondary)_25%,transparent)]" />
              </div>
              <div className="space-y-2">
                <label htmlFor="contact-topic" className="text-sm font-semibold text-foreground">What is this about?</label>
                <StorefrontSelect id="contact-topic" name="topic" size="lg" className="w-full" value={incident ? "incident" : quote ? "quote" : "general"} onChange={(v) => { setIncident(v === "incident"); setQuote(v === "quote"); }} options={[{ value: "general", label: "A question" }, { value: "quote", label: "A bulk order or price quote (more than 999 units)" }, { value: "incident", label: "A problem after using a product (crop damage, injury, suspected fake)" }]} />
              </div>
              {quote && !incident && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label htmlFor="contact-quote-product" className="text-sm font-semibold text-foreground">Product name</label>
                    <Input id="contact-quote-product" name="product" required maxLength={120} defaultValue={prefill.product} className="h-12 rounded-xl border-border/60 bg-muted/50" />
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="contact-quote-qty" className="text-sm font-semibold text-foreground">Quantity wanted</label>
                    <Input id="contact-quote-qty" name="quantity" type="number" inputMode="numeric" min={1} required defaultValue={prefill.quantity} className="h-12 rounded-xl border-border/60 bg-muted/50" />
                  </div>
                </div>
              )}
              {incident && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <label htmlFor="contact-product" className="text-sm font-semibold text-foreground">Product name</label>
                    <Input id="contact-product" name="product" required maxLength={120} placeholder="As written on the pack" className="h-12 rounded-xl border-border/60 bg-muted/50" />
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="contact-lot" className="text-sm font-semibold text-foreground">Lot or batch number <span className="font-normal text-muted-foreground">(on the pack)</span></label>
                    <Input id="contact-lot" name="lot" maxLength={120} placeholder="e.g. LOT-2026-114" className="h-12 rounded-xl border-border/60 bg-muted/50" />
                  </div>
                </div>
              )}
              <div className="space-y-2">
                <label htmlFor="contact-message" className="text-sm font-semibold text-foreground">How can we help?</label>
                <Textarea id="contact-message" name="message" required minLength={5} maxLength={4000} placeholder="Describe your crop or pest problem..." rows={5} className="resize-none rounded-xl border-border/60 bg-muted/50 transition-shadow focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--secondary)_25%,transparent)]" />
              </div>
              <button
                type="submit"
                disabled={state === "sending"}
                className="btn-shimmer group inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-primary via-primary-mid to-primary text-base font-semibold text-primary-foreground shadow-[0_12px_30px_-14px_rgba(27,94,32,0.55)] transition-all duration-300 hover:scale-[1.01] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Send message
                <Send className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
              </button>
              <div role="status" aria-live="polite" className="min-h-6 text-sm">
                {state === "sent" && (
                  <p className="flex items-center gap-2 font-medium text-primary-ink"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Thanks, your message has been sent. The store will get back to you by email.</p>
                )}
                {state === "mail" && (
                  <p className="flex items-center gap-2 font-medium text-primary-ink"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Your email app should open with the message ready to send.</p>
                )}
                {state === "error" && (
                  <p className="text-destructive">{errorMsg}{chatLive && (<> You can also ask our <Link href="/chatbot" className="font-semibold text-primary-ink underline underline-offset-4">AI assistant</Link>.</>)}</p>
                )}
              </div>
            </form>
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
