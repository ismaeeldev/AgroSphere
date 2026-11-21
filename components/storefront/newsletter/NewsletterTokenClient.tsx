"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, MailX } from "lucide-react";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";

// SF3: /newsletter/confirm (auto-posts the single-use token) and /newsletter/unsubscribe (posts on a button press).
type State = { kind: "idle" } | { kind: "working" } | { kind: "done" } | { kind: "error"; reason: string; message: string };

export function NewsletterTokenClient({ mode, token }: { mode: "confirm" | "unsubscribe"; token: string }) {
  const [state, setState] = useState<State>(
    !token ? { kind: "error", reason: "invalid", message: "This link is incomplete." } : mode === "confirm" ? { kind: "working" } : { kind: "idle" }
  );
  const started = useRef(false);

  async function post() {
    setState({ kind: "working" });
    try {
      const res = await fetch(`/api/storefront/newsletter/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
      const body = await res.json().catch(() => null);
      if (res.ok) setState({ kind: "done" });
      else setState({ kind: "error", reason: body?.reason ?? "invalid", message: body?.message ?? "This link is not valid." });
    } catch {
      setState({ kind: "error", reason: "network", message: "We could not reach the store. Check your connection and reload this page." });
    }
  }

  useEffect(() => {
    if (mode !== "confirm" || !token || started.current) return; // StrictMode double effect: the token is single-use
    started.current = true;
    void post();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, token]);

  const confirm = mode === "confirm";
  return (
    <div className="au-rise flex flex-col" aria-live="polite">
      {state.kind === "working" && (
        <>
          <StateBadge tone="neutral"><Loader2 className="au-spinner size-6" aria-hidden="true" /></StateBadge>
          <div className="mt-5"><AuthHeader title={confirm ? "Confirming your subscription…" : "Unsubscribing…"} description="This takes a moment." /></div>
        </>
      )}
      {state.kind === "idle" && (
        <>
          <StateBadge tone="warning"><MailX className="size-6" strokeWidth={1.5} aria-hidden="true" /></StateBadge>
          <div className="mt-5"><AuthHeader title="Unsubscribe from our emails?" description="You will stop receiving offers and farming tips. You can sign up again at any time." /></div>
          <button type="button" onClick={post} className="auth-btn mt-7">Yes, unsubscribe me</button>
          <Link href="/" className="auth-link auth-link--muted mt-3 self-center">No, keep me subscribed</Link>
        </>
      )}
      {state.kind === "done" && (
        <>
          <StateBadge tone="success"><CheckCircle2 className="size-6" strokeWidth={1.5} aria-hidden="true" /></StateBadge>
          <div className="mt-5">
            <AuthHeader
              title={confirm ? "You are subscribed" : "You are unsubscribed"}
              description={confirm ? "Thank you. You will now get offers and farming tips by email, and every email has an unsubscribe link." : "You will not receive any more emails from this store."}
            />
          </div>
          <Link href="/" className="auth-btn mt-7">Continue shopping</Link>
        </>
      )}
      {state.kind === "error" && (
        <>
          <StateBadge tone="warning"><MailX className="size-6" strokeWidth={1.5} aria-hidden="true" /></StateBadge>
          <div className="mt-5"><AuthHeader title={state.reason === "expired" ? "This link has expired" : "We could not use this link"} description={state.message} /></div>
          {state.reason === "network" ? <button type="button" onClick={post} className="auth-btn mt-7">Try again</button> : <Link href="/#newsletter" className="auth-btn mt-7">{confirm ? "Sign up again" : "Back to the store"}</Link>}
          <Link href="/" className="auth-link auth-link--muted mt-3 self-center">Back to store home</Link>
        </>
      )}
    </div>
  );
}
