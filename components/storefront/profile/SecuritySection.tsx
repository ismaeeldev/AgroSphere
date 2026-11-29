"use client";

import { useRef, useState } from "react";
import { Eye, EyeOff, KeyRound, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { ModalHero } from "@/components/storefront/ui/ModalHero";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// SF2: account security for the signed-in customer: change password (current password required) and sign out of every other device.
// Talks to POST /api/storefront/profile/security. The current session stays signed in; every other session is revoked server-side.

const MIN = 8;

async function call(body: Record<string, unknown>): Promise<{ ok: boolean; status: number; message?: string; revoked?: number }> {
  const res = await fetch("/api/storefront/profile/security", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, message: typeof json?.message === "string" ? json.message : undefined, revoked: typeof json?.otherSessionsRevoked === "number" ? json.otherSessionsRevoked : undefined };
}

export function SecuritySection() {
  return (
    <section aria-labelledby="security-heading" className="space-y-3">
      <h2 id="security-heading" className="text-xl font-semibold tracking-tight">
        Security
      </h2>
      <div className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2 sm:p-6">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium">Password</p>
            <p className="mt-0.5 text-sm text-muted-foreground">Use a long password you do not use anywhere else.</p>
            <ChangePassword />
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium">Devices</p>
            <p className="mt-0.5 text-sm text-muted-foreground">Signed in on a shared or lost phone? Sign out everywhere else. You stay signed in here.</p>
            <SignOutOthers />
          </div>
        </div>
      </div>
    </section>
  );
}

function SignOutOthers() {
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  async function run() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const r = await call({ action: "sign_out_others" });
      if (r.ok) toast.success(r.revoked ? `Signed out of ${r.revoked} other ${r.revoked === 1 ? "device" : "devices"}.` : "No other devices were signed in.", { duration: TOAST_DURATION.success });
      else if (r.status === 401) {
        toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
        window.location.assign("/login?returnTo=/profile");
      } else toast.error(r.message ?? "We could not do that. Please try again.", { duration: TOAST_DURATION.error });
    } catch {
      toast.error("We could not reach the store. Check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <Button type="button" variant="outline" size="sm" className="mt-3 min-h-11 md:min-h-0" disabled={busy} aria-busy={busy} onClick={run}>
      {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LogOut aria-hidden="true" />}
      Sign out other devices
    </Button>
  );
}

function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  function onOpenChange(n: boolean) {
    if (busy) return;
    setOpen(n);
    if (!n) {
      setCurrent("");
      setNext("");
      setError(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (next.length < MIN) {
      setError(`Use at least ${MIN} characters for the new password.`);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await call({ action: "change_password", currentPassword: current, newPassword: next });
      if (r.ok) {
        toast.success("Password changed. Other devices were signed out.", { duration: TOAST_DURATION.success });
        setOpen(false);
        setCurrent("");
        setNext("");
      } else if (r.status === 401 && /session|sign in/i.test(r.message ?? "")) {
        toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
        window.location.assign("/login?returnTo=/profile");
      } else setError(r.message ?? "We could not change your password. Please try again.");
    } catch {
      setError("We could not reach the store. Check your connection and try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="mt-3 min-h-11 md:min-h-0" onClick={() => setOpen(true)}>
        Change password
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <form onSubmit={submit} className="grid gap-4">
            <ModalHero icon={<KeyRound />} title="Change your password" description="Your other devices will be signed out. You stay signed in here." />
            <div className="grid gap-1.5">
              <Label htmlFor="pw-current">Current password</Label>
              <div className="relative">
                <Input id="pw-current" type={show ? "text" : "password"} required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className="pe-11" />
                <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide passwords" : "Show passwords"} aria-pressed={show} className="absolute end-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none">
                  {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                </button>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pw-new">New password ({MIN}+ characters)</Label>
              <Input id="pw-new" type={show ? "text" : "password"} required minLength={MIN} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "pw-error" : undefined} />
              {error && (
                <p id="pw-error" role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="submit" className="min-h-11 md:min-h-10" disabled={busy || !current || !next} aria-busy={busy}>
                {busy && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {busy ? "Updating..." : "Change password"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
