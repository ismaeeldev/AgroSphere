"use client";

import { useState } from "react";

// F-106: "I lost my status link": the applicant types the email they applied with and gets a new link. The answer never says whether an application exists.
export function ResendStatusLinkForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    try {
      const res = await fetch("/api/get-started/resend-status-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const body = await res.json().catch(() => null);
      setMessage(typeof body?.message === "string" ? body.message : "");
      setState(res.ok ? "done" : "error");
    } catch {
      setMessage("We could not reach the server. Please try again.");
      setState("error");
    }
  }

  return (
    <form onSubmit={submit} className="mt-6 text-left" aria-label="Send me a new status link">
      <label htmlFor="status-email" className="text-sm font-medium">Email you applied with</label>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input id="status-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-base sm:text-sm" />
        <button type="submit" disabled={state === "busy"} aria-busy={state === "busy"} className="inline-flex min-h-11 items-center rounded-full border px-5 text-sm font-semibold disabled:opacity-60">Email me a new link</button>
      </div>
      {message && <p role={state === "error" ? "alert" : "status"} className={state === "error" ? "mt-2 text-sm text-destructive" : "mt-2 text-sm text-muted-foreground"}>{message}</p>}
    </form>
  );
}
