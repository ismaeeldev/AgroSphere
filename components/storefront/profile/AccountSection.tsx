"use client";

import { useState } from "react";
import { Check, Loader2, Mail, MailCheck, Pencil, ShieldAlert, UserX } from "lucide-react";
import { ModalHero } from "@/components/storefront/ui/ModalHero";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ACCOUNT_DELETED_FLAG } from "./AccountDeletedNotice";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function AccountSection({ name, email, memberSince }: { name: string; email: string; memberSince: string }) {
  return (
    <section aria-labelledby="account-heading" className="space-y-3">
      <h2 id="account-heading" className="text-xl font-semibold tracking-tight">Account info</h2>
      <div className="rounded-lg border bg-card p-4 sm:p-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Name</dt>
            <dd className="mt-1 font-medium" data-testid="profile-name">{name}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Email</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 font-medium">
              <Mail className="size-4 text-muted-foreground" aria-hidden="true" />
              <span data-testid="profile-email" className="break-all">{email}</span>
              <EmailChange />
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-muted-foreground">Member since</dt>
            <dd className="mt-1 font-medium" data-testid="profile-member-since">{memberSince}</dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-1 border-t pt-4">
          <ExportData />
          <DeleteAccount email={email} />
        </div>
      </div>
    </section>
  );
}

function EmailChange() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  function onOpenChange(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) {
      setValue("");
      setPassword("");
      setError(null);
      setSentTo(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/storefront/profile/email-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({ email: value, currentPassword: password }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        setSentTo(body?.newEmail ?? value.trim());
        toast.success("Verification link sent — check your new inbox", { duration: TOAST_DURATION.success });
      } else if (res.status === 401) {
        toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
        window.location.assign("/login?returnTo=/profile");
      } else {
        const message = body?.message ?? "Something went wrong. Please try again.";
        setError(message);
        toast.error(message, { duration: TOAST_DURATION.error });
      }
    } catch {
      const message = "We could not reach the store. Check your connection and try again.";
      setError(message);
      toast.error(message, { duration: TOAST_DURATION.error });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} className={`min-h-11 md:min-h-0 ${FOCUS}`}>
        <Pencil aria-hidden="true" /> Edit
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          {sentTo ? (
            <>
              <ModalHero tone="success" icon={<MailCheck />} title="Check your inbox" description={<>We&apos;ve sent a verification link to <span className="font-semibold text-foreground">{sentTo}</span>. Your current email stays active until you confirm.</>} />
              <DialogFooter>
                <Button type="button" className="min-h-11 md:min-h-10" onClick={() => onOpenChange(false)}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={submit} className="grid gap-4">
              <ModalHero icon={<Mail />} title="Change your email" description="We'll email a link to the new address. Nothing changes until you click it." />
              <div className="grid gap-1.5">
                <Label htmlFor="new-email">New email</Label>
                <Input id="new-email" type="email" required autoComplete="email" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "new-email-error" : undefined} />
                {error && <p id="new-email-error" role="alert" className="text-sm text-destructive">{error}</p>}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="email-change-password">Current password</Label>
                <Input id="email-change-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <DialogFooter>
                <Button type="submit" className="min-h-11 md:min-h-10" disabled={busy || value.trim().length === 0 || password.length === 0} aria-busy={busy}>
                  {busy && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                  {busy ? "Sending..." : "Send verification link"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ExportData() {
  const [busy, setBusy] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/storefront/profile/export", { method: "POST", signal: AbortSignal.timeout(45000) });
      if (res.status === 401) {
        toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
        window.location.assign("/login?returnTo=/profile");
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        toast.error(body?.message ?? "We could not prepare your data. Please try again.", { duration: TOAST_DURATION.error });
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-data.json";
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Your data was downloaded.", { duration: TOAST_DURATION.success });
    } catch {
      toast.error("We could not reach the store. Check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" onClick={download} disabled={busy} className={`inline-flex min-h-11 items-center gap-2 rounded-sm text-sm underline-offset-4 hover:underline disabled:opacity-60 md:min-h-0 ${FOCUS}`}>
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      Download my data
    </button>
  );
}

function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/storefront/profile/delete-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({ confirmation: typed }),
      });
      if (res.ok) {
        try {
          sessionStorage.setItem(ACCOUNT_DELETED_FLAG, "1");
        } catch {
          /* ignore */
        }
        window.location.href = "/";
        return;
      }
      if (res.status === 401) {
        toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
        window.location.assign("/login?returnTo=/profile");
        return;
      }
      const body = await res.json().catch(() => null);
      const message = body?.message ?? "We could not delete your account. Please try again.";
      setError(message);
      toast.error(message, { duration: TOAST_DURATION.error });
    } catch {
      const message = "We could not reach the store. Check your connection and try again.";
      setError(message);
      toast.error(message, { duration: TOAST_DURATION.error });
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`inline-flex min-h-11 items-center rounded-sm text-sm text-destructive underline-offset-4 hover:underline md:min-h-0 ${FOCUS}`}>
        Delete my account
      </button>
      <Dialog
        open={open}
        onOpenChange={(n) => {
          if (busy) return;
          setOpen(n);
          if (!n) {
            setTyped("");
            setError(null);
          }
        }}
      >
        <DialogContent>
          <ModalHero tone="danger" icon={<UserX />} title="Delete your account?" description="This can't be undone. Here is exactly what happens:" />
          <ul className="grid gap-2.5 rounded-2xl border border-destructive/15 bg-destructive/5 p-4 text-sm text-foreground/85">
            <li className="flex items-start gap-2.5"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />Your personal information is permanently removed.</li>
            <li className="flex items-start gap-2.5"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />Past orders stay on record for the seller&apos;s legal and accounting needs, no longer linked to you.</li>
            <li className="flex items-start gap-2.5"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />You will be signed out on every device.</li>
          </ul>
          <div className="grid gap-1.5">
            <Label htmlFor="delete-confirm">
              Type <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.8125rem] break-all">{email}</span> to confirm
            </Label>
            <div className="relative">
              <Input id="delete-confirm" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} className="pe-10" />
              <Check className={`pointer-events-none absolute end-3 top-1/2 size-5 -translate-y-1/2 text-success-ink transition-[opacity,scale] duration-200 motion-reduce:transition-none ${typed === email ? "scale-100 opacity-100" : "scale-50 opacity-0"}`} aria-hidden="true" />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11 md:min-h-10" disabled={busy} onClick={() => setOpen(false)}>Keep my account</Button>
            <Button type="button" variant="destructive" className="min-h-11 bg-destructive text-white hover:bg-destructive/90 disabled:bg-destructive/10 disabled:text-destructive/60 md:min-h-10" disabled={busy || typed !== email} aria-busy={busy} onClick={confirm}>
              {busy && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {busy ? "Deleting..." : "Delete my account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
