"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { api, failToast } from "./api";

// Platform staff invite acceptance (Super Admin console theme). Same endpoint and payload as before; the page frames it in ConsoleShell.
export function AcceptInviteForm({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    const r = await api("/api/platform/staff-invite/accept", "POST", { token, name, password });
    setBusy(false);
    if (r.ok) {
      setDone(true);
      toast.success("Account created. Sign in to continue.");
    } else {
      setErr(r.message);
      failToast(r);
      shake();
    }
  }
  if (done)
    return (
      <div role="status" className="au-rise flex flex-col">
        <StateBadge tone="success">
          <CheckCircle2 className="auth-check size-7" strokeWidth={1.6} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader title="Your account is ready" description="Sign in to continue. You will be asked to set up multi-factor authentication before you reach the console." />
        </div>
        <Link href="/super-admin/login" className="auth-btn mt-7">
          Sign in
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    );
  return (
    <div className="au-rise">
      <AuthHeader eyebrow="Platform invitation" title="Join AgroSphere platform administration" description="Create your account. You will set up two-factor authentication on your first sign-in." />
      <form ref={formRef} onSubmit={submit} className="mt-8 flex flex-col gap-4">
        <AuthField label="Your name" id="ai-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus />
        <PasswordInput label="Password (12+ characters)" id="ai-pw" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" strength={{ minLength: 12 }} />
        {err && <AuthNotice tone="error">{err}</AuthNotice>}
        <CountdownButton pending={busy} pendingLabel="Creating account…" arrow>
          Create account
        </CountdownButton>
      </form>
    </div>
  );
}
