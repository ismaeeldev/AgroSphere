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
      <label htmlFor={`${uid}-email`} className="mb-2 block text-sm font-semibold uppercase tracking-wider text-white">Email updates</label>
      <div className="flex gap-2">
        <input id={`${uid}-email`} type="email" inputMode="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} disabled={phase === "sent"} placeholder="you@example.com" className="h-11 min-w-0 flex-1 rounded-full border border-white/40 bg-white/10 px-4 text-sm text-white outline-none placeholder:text-white/70 focus-visible:ring-2 focus-visible:ring-white" />
        <button type="submit" disabled={phase !== "form"} className="h-11 shrink-0 rounded-full bg-white px-5 text-sm font-semibold text-primary-ink outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent disabled:opacity-70">
          {phase === "sending" ? "Sending" : "Subscribe"}
        </button>
      </div>
      <input ref={honey} type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <label className="mt-2 flex min-h-11 items-start gap-2 text-xs text-white">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-white" />
        <span>I agree to receive emails from {storeName} and can unsubscribe at any time.</span>
      </label>
      <p role="status" aria-live="polite" className={cn("mt-1 min-h-10 text-xs", msg?.tone === "err" ? "font-semibold text-white underline decoration-wavy" : "text-white")}>{msg?.text}</p>
    </form>
  );
}
