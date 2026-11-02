"use client";

import { useState } from "react";
import { Loader2, Mail, Pencil } from "lucide-react";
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
        <div className="mt-6 border-t pt-4">
          <DeleteAccount email={email} />
        </div>
      </div>
    </section>
  );
}

function EmailChange() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setValue("");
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
        body: JSON.stringify({ email: value }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) setSentTo(body?.newEmail ?? value.trim());
      else setError(body?.message ?? "Something went wrong. Please try again.");
    } catch {
      setError("We could not reach the store. Check your connection and try again.");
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
              <DialogHeader>
                <DialogTitle>Check your inbox</DialogTitle>
                <DialogDescription>
                  We&apos;ve sent a verification link to {sentTo}. Your current email remains active until you confirm.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button type="button" onClick={() => onOpenChange(false)}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={submit} className="grid gap-4">
              <DialogHeader>
                <DialogTitle>Change your email</DialogTitle>
                <DialogDescription>We&apos;ll email a link to the new address. Nothing changes until you click it.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-1.5">
                <Label htmlFor="new-email">New email</Label>
                <Input id="new-email" type="email" required autoComplete="email" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} aria-describedby={error ? "new-email-error" : undefined} />
                {error && <p id="new-email-error" role="alert" className="text-sm text-destructive">{error}</p>}
              </div>
              <DialogFooter>
                <Button type="submit" className="min-h-11 md:min-h-0" disabled={busy || value.trim().length === 0}>
                  {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                  Send Verification
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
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
      const body = await res.json().catch(() => null);
      setError(body?.message ?? "We could not delete your account. Please try again.");
    } catch {
      setError("We could not reach the store. Check your connection and try again.");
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
          setOpen(n);
          if (!n) {
            setTyped("");
            setError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete my account</DialogTitle>
            <DialogDescription>
              This permanently removes your personal information. Your past orders remain on record for the seller&apos;s legal/accounting purposes, but will no longer be linked to your identity. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="delete-confirm">
              Type <span className="font-mono break-all">{email}</span> to confirm
            </Label>
            <Input id="delete-confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11 md:min-h-0" disabled={busy} onClick={() => setOpen(false)}>Keep my account</Button>
            <Button type="button" variant="destructive" className="min-h-11 md:min-h-0" disabled={busy || typed !== email} onClick={confirm}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Delete my account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
