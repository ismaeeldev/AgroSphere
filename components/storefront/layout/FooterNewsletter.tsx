"use client";

import { useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// SF-C: compact footer sign-up wired to the REAL double opt-in endpoint (/api/storefront/newsletter, same as the home section). The result renders
// into a reserved min-height slot (aria-live), so neither success nor an error moves the footer. Consent is explicit; the honeypot is the same
// hidden `website` field the endpoint checks.
type Phase = "form" | "sending" | "sent";

export function FooterNewsletter({ storeName }: { storeName: string }) {
  const uid = useId();
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("form");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const honey = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (phase === "sending") return;
    if (!consent) return setMsg({ tone: "err", text: "Tick the box to agree to receive emails." });
    setMsg(null);
    setPhase("sending");
    try {
      const res = await fetch("/api/storefront/newsletter", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, consent: true, website: honey.current?.value ?? "" }) });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        setMsg({ tone: "ok", text: data?.message ?? "Check your inbox to confirm." });
        setPhase("sent");
      } else {
        setMsg({ tone: "err", text: res.status === 429 ? "Too many attempts. Try again in a few minutes." : (data?.message ?? "Something went wrong. Please try again.") });
        setPhase("form");
      }
    } catch {
      setMsg({ tone: "err", text: "We could not reach the store. Check your connection and try again." });
      setPhase("form");
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label={`Email updates from ${storeName}`} className="w-full max-w-sm">
      <label htmlFor={`${uid}-email`} className="mb-3 block text-xs font-bold uppercase tracking-[0.18em] text-white">Email updates</label>
      <div className="group flex h-12 items-center rounded-full border border-white/25 bg-white/[0.08] p-1 pl-4 transition-colors duration-200 focus-within:border-white/70 focus-within:bg-white/[0.12] motion-reduce:transition-none">
        <input id={`${uid}-email`} type="email" inputMode="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} disabled={phase === "sent"} placeholder="Your email" className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/60 disabled:opacity-60" />
        <button type="submit" disabled={phase !== "form"} className="relative inline-flex h-9 shrink-0 items-center rounded-full before:absolute before:-inset-y-1 before:-inset-x-1 before:content-[''] bg-white px-4 text-[13px] font-semibold text-primary-ink shadow-sm transition-transform duration-200 hover:bg-white/95 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent disabled:opacity-70 motion-reduce:transition-none">
          {phase === "sending" ? "Sending…" : phase === "sent" ? "Subscribed" : "Subscribe"}
        </button>
      </div>
      <input ref={honey} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <label className="mt-3 flex items-start gap-2.5 text-xs leading-relaxed text-white/90">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-px size-4 shrink-0 cursor-pointer rounded-[5px] border border-white/50 bg-transparent accent-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent" />
        <span>I agree to receive emails from {storeName} and can unsubscribe at any time.</span>
      </label>
      <p role="status" aria-live="polite" className={cn("mt-1 min-h-10 text-xs", msg?.tone === "err" ? "font-semibold text-white underline decoration-wavy" : "text-white")}>{msg?.text}</p>
    </form>
  );
}
