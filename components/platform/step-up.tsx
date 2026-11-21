"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RateLimitNotice, retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Module 13 (RX5) - client side of the MFA step-up. Sensitive platform mutations answer 403 { error: "mfa_step_up_required" } until the
// operator confirms an authenticator code (POST /api/platform/mfa/step-up sets a 10-minute httpOnly cookie). stepUpFetch() is a drop-in
// fetch: on that one error it asks <StepUpHost/> (mounted once in the platform layout) for a code, then retries the request ONCE.
// If the operator cancels (or no host is mounted) the original 403 response is returned so the caller shows its normal error.
type Resolver = (ok: boolean) => void;
let openPrompt: ((resolve: Resolver) => void) | null = null;

function isStepUpRequired(body: unknown): boolean {
  return !!body && typeof body === "object" && (body as { error?: unknown }).error === "mfa_step_up_required";
}

let inFlight: Promise<boolean> | null = null;
function requestStepUp(): Promise<boolean> {
  // Parallel mutations share ONE dialog.
  if (inFlight) return inFlight;
  if (!openPrompt) return Promise.resolve(false);
  const open = openPrompt;
  inFlight = new Promise<boolean>((resolve) => open((ok) => { inFlight = null; resolve(ok); }));
  return inFlight;
}

export async function stepUpFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status !== 403) return res;
  const body = await res.clone().json().catch(() => null);
  if (!isStepUpRequired(body)) return res;
  const ok = await requestStepUp();
  return ok ? fetch(input, init) : res;
}

export function StepUpHost() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false); // DEC-2: recovery code instead of the authenticator code
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const retry = useRetryCountdown();
  const resolver = useRef<Resolver | null>(null);

  useEffect(() => {
    openPrompt = (resolve) => {
      resolver.current = resolve;
      setCode("");
      setError(null);
      setOpen(true);
    };
    return () => {
      openPrompt = null;
      resolver.current?.(false);
      resolver.current = null;
    };
  }, []);

  function finish(ok: boolean) {
    const r = resolver.current;
    resolver.current = null;
    setOpen(false);
    r?.(ok);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || retry.locked) return;
    if (recovery ? code.replace(/[\s-]/g, "").length !== 10 : !/^\d{6}$/.test(code)) {
      setError(recovery ? "Enter one of your 10-character recovery codes." : "Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/platform/mfa/step-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: code }),
      });
      if (res.ok) {
        finish(true);
        return;
      }
      if (res.status === 401) {
        finish(false);
        window.location.assign("/super-admin/login");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { message?: string; retryAfterSeconds?: unknown };
      if (res.status === 429) {
        retry.start(retrySecondsFrom(data, res.headers.get("Retry-After")));
        setCode("");
      }
      setError(data.message ?? "Could not verify the code. Try again.");
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) finish(false); }}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>Confirm it is you</DialogTitle>
            <DialogDescription>This action needs a fresh authenticator code. Confirmation lasts 10 minutes.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="step-up-code">{recovery ? "Recovery code" : "Authenticator code"}</Label>
            <Input
              id="step-up-code"
              inputMode={recovery ? "text" : "numeric"}
              autoComplete={recovery ? "off" : "one-time-code"}
              maxLength={recovery ? 14 : 6}
              value={code}
              onChange={(e) => setCode(recovery ? e.target.value.slice(0, 14) : e.target.value.replace(/\D/g, "").slice(0, 6))}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "step-up-error" : undefined}
              autoFocus
              disabled={retry.locked}
            />
            <button type="button" className="self-start text-sm underline underline-offset-4" onClick={() => { setRecovery((r) => !r); setCode(""); setError(null); }}>{recovery ? "Use my authenticator app instead" : "Lost your phone? Use a recovery code"}</button>
            <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many incorrect codes. The code field is temporarily disabled." />
            {error && !retry.locked ? <p id="step-up-error" role="alert" className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => finish(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || retry.locked || (recovery ? code.replace(/[\s-]/g, "").length !== 10 : code.length !== 6)}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {busy ? "Verifying" : "Confirm"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
