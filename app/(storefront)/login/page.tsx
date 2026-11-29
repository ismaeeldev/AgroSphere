"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader } from "@/components/auth/AuthCard";
import { AuthNotice } from "@/components/auth/AuthNotice";
import { CountdownButton } from "@/components/auth/CountdownButton";
import { PasswordInput } from "@/components/auth/PasswordInput";
import { useShake } from "@/components/auth/useShake";
import { RateLimitNotice, retrySecondsFrom, useRetryCountdown } from "@/components/shared/RateLimitNotice";
import { useStoreBrand } from "@/components/storefront/layout/BrandContext";
import { mapApiErrorToFields } from "@/lib/form-errors";
import { parseApiError } from "@/lib/api-error";
import { rateLimitMessage } from "@/lib/toasts";
import { isValidRedirectTarget, readRequestedRedirect, withReturnTo } from "@/lib/redirect-validation";
import { CART_MERGED_FLAG } from "@/components/storefront/auth/CartMergedNotice";

// Module 7.5 (SRS 4.1) — login wiring. NOT NextAuth signIn("credentials"): this project registers
// no Credentials provider (incompatible with database sessions — see lib/auth/tenant-auth.ts and
// docs/PROJECT-STATE.md's Module 7.5 decision). The sequence below is the whole point of SRS 4.1's
// "merge before any post-login redirect completes", so every step is AWAITED, in order:
//   1. POST /api/customer/login         → real database Session + cookie (tenant from subdomain)
//   2. POST /api/customer/cart/merge    → awaits Module 7.4's mergeCartOnLogin server-side
//   3. window.location.href = target    → only now. A HARD navigation, never router.push(): the
//      router-cache auth-bypass bug class (app/(dashboard)/dashboard/login/page.tsx) applies here too.
// SF2: the visual frame (split screen, floating-label fields, countdown button) is the shared auth
// design system (docs/AUTH-DESIGN-SYSTEM.md); behaviour is unchanged apart from inline errors and a 30 s timeout.

const REQUEST_TIMEOUT_MS = 30_000;

function postLoginTarget(fallback = "/"): string {
  const requested = readRequestedRedirect(window.location.search);
  return isValidRedirectTarget(requested) ? requested : fallback;
}

export default function LoginPage() {
  const brand = useStoreBrand();
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [signupHref, setSignupHref] = useState("/signup");
  const [forCheckout, setForCheckout] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- reads window.location after mount (hydration-safe) */
    setSignupHref(withReturnTo("/signup", window.location.search));
    const requested = readRequestedRedirect(window.location.search);
    setForCheckout(typeof requested === "string" && requested.startsWith("/checkout"));
    if (new URLSearchParams(window.location.search).get("notice") === "password_reset") {
      setNotice("Your password was changed. Sign in with your new password.");
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  // Autofocus the email field only where there is a mouse/trackpad: on a phone it would pop the keyboard up and hide the form.
  useEffect(() => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) document.getElementById("email")?.focus();
  }, []);
  // Synchronous guard: state updates are async, so two fast Enter presses could both pass `loading`.
  const submittingRef = useRef(false);
  const { user } = useAuth();
  const retry = useRetryCountdown();
  const { ref: formRef, shake } = useShake<HTMLFormElement>();

  // A signed-in customer has no business on /login: send them on (hard navigation, like the submit path).
  useEffect(() => {
    if (user) window.location.replace(postLoginTarget("/profile"));
  }, [user]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current || loading || retry.locked || done) return;
    submittingRef.current = true;
    setLoading(true);
    setError(null);
    setFieldErrors({});

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let succeeded = false;
    try {
      const response = await fetch("/api/customer/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (response.status === 429) {
          retry.start(retrySecondsFrom(body, response.headers.get("Retry-After")));
          setError(rateLimitMessage(body, "Too many attempts. Please wait and try again.", response.headers.get("Retry-After")));
          return;
        }
        const mapped = mapApiErrorToFields(body);
        if (Object.keys(mapped.fields).length > 0) {
          setFieldErrors(mapped.fields);
        } else {
          setError(parseApiError(body).message);
        }
        setPassword("");
        passwordRef.current?.focus();
        shake();
        return;
      }

      // Step 2 — awaited. A merge failure must not strand a correctly signed-in farmer on the login
      // page: the merge is one transaction, so on failure the guest cart is untouched (not lost).
      try {
        const mergeRes = await fetch("/api/customer/cart/merge", { method: "POST" });
        const merge = mergeRes.ok ? await mergeRes.json().catch(() => null) : null;
        if (merge?.merged) sessionStorage.setItem(CART_MERGED_FLAG, "1");
      } catch {
        /* see above */
      }

      // Step 3 — only after the merge response has arrived. Keep the button busy while the browser navigates.
      succeeded = true;
      setDone(true);
      window.location.href = postLoginTarget();
    } catch (err) {
      setError(
        err instanceof DOMException && err.name === "AbortError"
          ? "This is taking longer than expected. Check your connection and try again."
          : navigator.onLine === false
            ? "You appear to be offline. Reconnect and try again."
            : "We couldn't reach the store. Check your connection and try again."
      );
      shake();
    } finally {
      window.clearTimeout(timer);
      if (!succeeded) {
        submittingRef.current = false;
        setLoading(false);
      }
    }
  };

  return (
    <div className="au-rise">
      <AuthHeader
        eyebrow="Welcome back"
        title={`Sign in to ${brand.name}`}
        description={forCheckout ? "Sign in to finish checking out. Your cart is saved." : "Use the email and password you registered with."}
      />
      {notice && (
        <div className="mt-6">
          <AuthNotice tone="success">{notice}</AuthNotice>
        </div>
      )}
      <form ref={formRef} onSubmit={handleSubmit} className="mt-7 flex flex-col gap-4">
        <AuthField label="Email" id="email" name="email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required disabled={done} error={fieldErrors.email} />
        <PasswordInput label="Password" id="password" name="password" ref={passwordRef} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" disabled={done} error={fieldErrors.password} />
        <div className="-mt-1 flex justify-end">
          <Link href="/forgot-password" className="auth-link">
            Forgot password?
          </Link>
        </div>
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many sign-in attempts. Sign in is temporarily disabled." />
        <div className="auth-slot" data-open={error && !retry.locked ? "true" : "false"}>
          <div>{error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}</div>
        </div>
        <CountdownButton pending={loading && !done} done={done} doneLabel="Signed in" pendingLabel="Signing in…" lockedSeconds={retry.secondsLeft} arrow>
          Sign in
        </CountdownButton>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href={signupHref} className="auth-link inline-flex">
          Create a free account
        </Link>
      </p>
    </div>
  );
}
