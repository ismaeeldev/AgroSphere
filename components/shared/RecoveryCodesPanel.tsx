"use client";

import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { AuthHeader } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";

// DEC-2: one-time display of the 10 single-use MFA recovery codes (at enrolment and after regeneration). The codes exist in the browser
// only for this view; the server stores hashes. Copy / download let the owner file them in a password manager or print them.
export function RecoveryCodesPanel({ codes, onDone, doneLabel = "I have saved my codes" }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable: the codes stay selectable */
    }
  }

  function download() {
    const blob = new Blob([`AgroSphere MFA recovery codes\nEach code works once.\n\n${text}\n`], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "agrosphere-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="au-rise flex flex-col gap-5">
      <AuthHeader title="Save your recovery codes" description="If you lose your phone, each of these ten codes can replace one authenticator code, once. They are shown only now. Store them somewhere safe." />
      <ul className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted p-3 font-mono text-sm select-all" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex gap-2">
        <button type="button" onClick={() => void copy()} className="auth-iconbtn border border-border gap-2 px-3" aria-label={copied ? "Codes copied" : "Copy codes"}>
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
          <span className="text-sm">{copied ? "Copied" : "Copy"}</span>
        </button>
        <button type="button" onClick={download} className="auth-iconbtn border border-border gap-2 px-3" aria-label="Download codes as a text file">
          <Download className="size-4" aria-hidden="true" />
          <span className="text-sm">Download</span>
        </button>
      </div>
      <AuthNotice tone="error">These codes will not be shown again. Generating a new set later invalidates this one.</AuthNotice>
      <CountdownButton type="button" onClick={onDone} arrow>
        {doneLabel}
      </CountdownButton>
    </div>
  );
}
