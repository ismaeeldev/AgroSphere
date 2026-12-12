"use client";

import { useState } from "react";

// "Already started?": emails a fresh resume link for an in-progress application (POST /api/get-started/resend-draft-link). The answer is identical whether or
// not a draft exists for that address, so it can never be used to find out who has applied.
export function ResumeDraftForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    try {
      const res = await fetch("/api/get-started/resend-draft-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const body = await res.json().catch(() => null);
      setMessage(typeof body?.message === "string" ? body.message : res.ok ? "If an in-progress application exists for that email, a link has been sent." : "Something went wrong. Please try again.");
      setState(res.ok ? "done" : "error");
    } catch {
      setMessage("We could not reach the server. Please try again.");
      setState("error");
    }
  }

  return (
    <form onSubmit={submit} aria-label="Email me a link to continue my application" className="mx-auto mt-8 max-w-2xl rounded-2xl border border-border bg-card/70 p-5 text-left sm:p-6">
      <h2 className="text-base font-semibold text-foreground">Already started an application?</h2>
      <p className="mt-1 text-sm text-muted-foreground">Enter the email you used and we will send you a link to carry on from any device.</p>
      <label htmlFor="resume-email" className="mt-4 block text-sm font-medium">Email you applied with</label>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input id="resume-email" type="email" required autoComplete="email" inputMode="email" autoCapitalize="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <button type="submit" disabled={state === "busy"} aria-busy={state === "busy"} className="inline-flex min-h-11 items-center rounded-full border border-border px-5 text-sm font-semibold outline-none transition-colors hover:bg-secondary/10 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
          {state === "busy" ? "Sending…" : "Email me the link"}
        </button>
      </div>
      {message && <p role={state === "error" ? "alert" : "status"} className={state === "error" ? "mt-2 text-sm text-destructive" : "mt-2 text-sm text-muted-foreground"}>{message}</p>}
    </form>
  );
}
