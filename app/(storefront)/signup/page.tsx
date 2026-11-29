"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { AuthField } from "@/components/auth/AuthField";
import { AuthHeader, StateBadge } from "@/components/auth/AuthCard";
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

// Module 7.5 (SRS 4.1) — signup wiring. POST /api/customer/signup creates the customer on THIS subdomain's tenant,
// signs them in, and AWAITS the guest-cart merge server-side before it responds — so by the time
// the confirmation state renders, the merged cart already exists. "Continue shopping" is a hard
// navigation (never router.push — router-cache auth-bypass bug class).
// SF2: frame + fields are the shared auth design system (docs/AUTH-DESIGN-SYSTEM.md); behaviour unchanged,
// field errors (e.g. email already registered) now render inline.

const MIN_PASSWORD = 8;
const REQUEST_TIMEOUT_MS = 30_000;

export default function SignupPage() {
  const brand = useStoreBrand();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [marketing, setMarketing] = useState(false); // DEC-4: unchecked by default
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loginHref, setLoginHref] = useState("/login");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads window.location after mount (hydration-safe)
  useEffect(() => setLoginHref(withReturnTo("/login", window.location.search)), []);
  // Autofocus the first field only where there is a mouse/trackpad: on a phone it would pop the keyboard up and hide the form.
  useEffect(() => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) document.getElementById("name")?.focus();
  }, []);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const done = sentTo !== null;
  const retry = useRetryCountdown();
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  // Synchronous double-submit guard (state updates are async; two fast Enters could both pass `loading`).
  const submittingRef = useRef(false);

  const continueShopping = () => {
    const requested = readRequestedRedirect(window.location.search);
    window.location.href = isValidRedirectTarget(requested) ? requested : "/";
  };

  // A customer who was already signed in on arrival has no business here: send them on.
  const { user } = useAuth();
  useEffect(() => {
    if (!user || done) return;
    const requested = readRequestedRedirect(window.location.search);
    window.location.replace(isValidRedirectTarget(requested) ? requested : "/profile");
  }, [user, done]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submittingRef.current || loading || retry.locked) return;
    setError(null);
    const local: Record<string, string> = {};
    if (!name.trim()) local.name = "Enter your full name.";
    if (!email.trim()) local.email = "Enter your email address.";
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) local.email = "Enter a valid email address, like name@example.com.";
    if (password.length < MIN_PASSWORD) local.password = `Use at least ${MIN_PASSWORD} characters.`;
    if (!agreed) setError("Please accept the Terms of Service and Privacy Policy to continue.");
    setFieldErrors(local);
    if (Object.keys(local).length > 0 || !agreed) {
      shake();
      // Move focus to the first problem so keyboard and screen-reader users land on it (web.dev sign-up guidance).
      const first = (["name", "email", "password"] as const).find((k) => local[k]);
      document.getElementById(first ?? "terms")?.focus();
      return;
    }
    submittingRef.current = true;
    setLoading(true);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch("/api/customer/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email, password, marketingOptIn: marketing }),
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 429) {
          retry.start(retrySecondsFrom(body, response.headers.get("Retry-After")));
          setError(rateLimitMessage(body, "Too many attempts. Please wait and try again.", response.headers.get("Retry-After")));
          return;
        }
        const mapped = mapApiErrorToFields(body);
        if (Object.keys(mapped.fields).length > 0) setFieldErrors(mapped.fields);
        else setError(parseApiError(body).message);
        shake();
        return;
      }
      if (body?.cartMerged) {
        try {
          sessionStorage.setItem(CART_MERGED_FLAG, "1");
        } catch {
          /* private mode — the notice is a nicety */
        }
      }
      setSentTo(typeof body?.email === "string" ? body.email : email);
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
      submittingRef.current = false;
      setLoading(false);
    }
  };

  if (done) {
    return (
      <div className="au-rise flex flex-col" role="status">
        <StateBadge tone="success">
          <MailCheck className="size-6" strokeWidth={1.5} aria-hidden="true" />
        </StateBadge>
        <div className="mt-5">
          <AuthHeader
            title="Check your inbox"
            description={
              <>
                We emailed <span className="break-all font-semibold text-foreground">{sentTo}</span>. If this is a new account, open the verification link in that email to confirm it. If you already had an account with us, the email tells you how to sign in or reset your password.
              </>
            }
          />
        </div>
        <button type="button" onClick={continueShopping} className="auth-btn mt-7">
          Continue shopping
          <span aria-hidden="true" className="au-arrow">
            →
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="au-rise">
      <AuthHeader eyebrow="Create your account" title={`Join ${brand.name}`} description="Order crop protection products, track deliveries and get expert help. It takes under a minute." />
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-7 flex flex-col gap-4">
        <AuthField label="Full name" id="name" name="name" autoComplete="name" autoCapitalize="words" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} required error={fieldErrors.name} />
        <AuthField label="Email" id="email" name="email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} required error={fieldErrors.email} />
        <PasswordInput
          label={`Password (${MIN_PASSWORD}+ characters)`}
          id="password"
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="new-password"
          strength={{ minLength: MIN_PASSWORD }}
          error={fieldErrors.password}
        />
        <label htmlFor="terms" className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed text-muted-foreground">
          <input type="checkbox" id="terms" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 size-5 shrink-0 cursor-pointer accent-[color:var(--primary)]" />
          <span>
            I agree to the{" "}
            <a href={`${brand.legalBaseUrl ?? ""}/terms`} className="font-semibold text-primary-ink underline underline-offset-4">
              Terms of Service
            </a>{" "}
            and{" "}
            <a href={`${brand.legalBaseUrl ?? ""}/privacy`} className="font-semibold text-primary-ink underline underline-offset-4">
              Privacy Policy
            </a>
            .
          </span>
        </label>
        <label htmlFor="marketing" className="flex min-h-11 cursor-pointer items-start gap-3 text-sm leading-relaxed text-muted-foreground">
          <input type="checkbox" id="marketing" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-1 size-5 shrink-0 cursor-pointer accent-[color:var(--primary)]" />
          <span>Email me offers and reminders about items left in my cart (optional, unsubscribe any time).</span>
        </label>
        <RateLimitNotice secondsLeft={retry.secondsLeft} announce="Too many sign-up attempts. Create account is temporarily disabled." />
        <div className="auth-slot" data-open={error && !retry.locked ? "true" : "false"}>
          <div>{error && !retry.locked && <AuthNotice tone="error">{error}</AuthNotice>}</div>
        </div>
        <CountdownButton pending={loading} pendingLabel="Creating account…" lockedSeconds={retry.secondsLeft} arrow>
          Create account
        </CountdownButton>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={loginHref} className="auth-link inline-flex">
          Sign in
        </Link>
      </p>
    </div>
  );
}
