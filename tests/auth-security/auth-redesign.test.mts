// Auth redesign, code-level (no browser): OTP editing rules, password strength, platform env pill, renderToString of the shared
// primitives in every state, and static scans (colours, inline script/style, reduced motion, 44px targets, aria) of the auth files.
// Run: npx tsx tests/auth-security/auth-redesign.test.mts
import "../helpers/css-stub.cjs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { otpInput, otpBackspace, otpDelete, otpMoveFocus, sanitizeDigits, isOtpComplete, toCells } from "../../lib/auth-ui/otp";
import { passwordStrength } from "../../lib/auth-ui/password-strength";
import { resolvePlatformEnv } from "../../lib/auth-ui/platform-env";
import { OtpInput } from "../../components/auth/OtpInput";
import { AuthField } from "../../components/auth/AuthField";
import { PasswordInput } from "../../components/auth/PasswordInput";
import { StrengthMeter } from "../../components/auth/StrengthMeter";
import { CountdownButton } from "../../components/auth/CountdownButton";
import { AuthNotice } from "../../components/auth/AuthNotice";
import { StatusPill } from "../../components/auth/StatusPill";
import { AuthHeader, StateBadge } from "../../components/auth/AuthCard";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("OTP editing rules", () => {
  it("sanitizes, caps and splits", () => {
    assert.equal(sanitizeDigits("12 34-56 78"), "123456");
    assert.deepEqual(toCells("12"), ["1", "2", "", "", "", ""]);
  });
  it("typing advances focus", () => assert.deepEqual(otpInput("", 0, "4"), { value: "4", focus: 1 }));
  it("typing in the middle replaces, never leaves a hole", () => {
    assert.deepEqual(otpInput("1234", 1, "9"), { value: "1934", focus: 2 });
    assert.deepEqual(otpInput("12", 4, "5"), { value: "125", focus: 3 });
  });
  it("paste fills forward from any cell; a full code replaces everything", () => {
    assert.deepEqual(otpInput("", 0, "123 456"), { value: "123456", focus: 5 });
    assert.equal(otpInput("99", 1, "654321").value, "654321");
    assert.equal(otpInput("", 0, "abc").value, "");
  });
  it("backspace clears in place, or steps back when empty", () => {
    assert.deepEqual(otpBackspace("123", 2), { value: "12", focus: 2 });
    assert.deepEqual(otpBackspace("12", 2), { value: "1", focus: 1 });
    assert.deepEqual(otpBackspace("", 0), { value: "", focus: 0 });
    assert.deepEqual(otpDelete("1234", 2), { value: "12", focus: 2 });
  });
  it("arrow / home / end navigation is clamped", () => {
    assert.equal(otpMoveFocus(0, "ArrowLeft"), 0);
    assert.equal(otpMoveFocus(5, "ArrowRight"), 5);
    assert.equal(otpMoveFocus(2, "Home"), 0);
    assert.equal(otpMoveFocus(2, "End"), 5);
    assert.equal(otpMoveFocus(2, "a"), null);
  });
  it("completeness triggers auto-submit only at 6 digits", () => {
    assert.equal(isOtpComplete("12345"), false);
    assert.equal(isOtpComplete("123456"), true);
  });
});

describe("password strength + env pill", () => {
  it("levels", () => {
    assert.equal(passwordStrength("", 8).level, 0);
    assert.equal(passwordStrength("abc", 8).label, "Too short");
    assert.equal(passwordStrength("password1", 8).level <= 2, true);
    assert.equal(passwordStrength("Tr0ub4dor&3-horse-staple", 8).label, "Strong");
  });
  it("environment label", () => {
    assert.equal(resolvePlatformEnv({ NODE_ENV: "development" }).label, "Development");
    assert.equal(resolvePlatformEnv({ NODE_ENV: "production" }).label, "Production");
    assert.equal(resolvePlatformEnv({ NODE_ENV: "production", NEXT_PUBLIC_IS_STAGING: "true" }).label, "Staging");
    assert.equal(resolvePlatformEnv({ NODE_ENV: "production", NEXT_PUBLIC_IS_STAGING: "yes" }).label, "Production");
  });
});

describe("primitives render in every state", () => {
  it("OtpInput: 6 cells, one-time-code on the first, group label, pending read-only", () => {
    const html = renderToString(h(OtpInput, { value: "12", onChange() {}, label: "Authenticator code" }));
    assert.equal((html.match(/auth-otp__cell/g) ?? []).length, 6);
    assert.match(html, /autoComplete="one-time-code"|autocomplete="one-time-code"/i);
    assert.match(html, /role="group"/);
    assert.match(renderToString(h(OtpInput, { value: "123456", onChange() {}, label: "Code", pending: true })), /data-pending="true"/);
    assert.match(renderToString(h(OtpInput, { value: "", onChange() {}, label: "Code", invalid: true })), /aria-invalid="true"/);
  });
  it("AuthField: label bound, error live region + describedby", () => {
    const html = renderToString(h(AuthField, { label: "Email", id: "e", error: "Bad email" }));
    assert.match(html, /for="e"/);
    assert.match(html, /aria-invalid="true"/);
    assert.match(html, /aria-live="polite"/);
    assert.match(html, /id="e-err"/);
  });
  it("PasswordInput: toggle is a labelled aria-pressed button; strength meter shows text", () => {
    const html = renderToString(h(PasswordInput, { label: "Password", value: "abc", onChange() {}, strength: { minLength: 8 } }));
    assert.match(html, /aria-label="Show password"/);
    assert.match(html, /aria-pressed="false"/);
    assert.match(html, /Too short/);
    assert.match(renderToString(h(StrengthMeter, { password: "Tr0ub4dor&3-horse", minLength: 8 })), /Strength:/);
  });
  it("CountdownButton: idle, pending, locked countdown, done", () => {
    const locked = renderToString(h(CountdownButton, { lockedSeconds: 42 }, "Go"));
    assert.match(locked, /Try again in/);
    assert.match(locked, /42/);
    assert.match(locked, /disabled/);
    assert.match(renderToString(h(CountdownButton, { pending: true, pendingLabel: "Signing in" }, "Go")), /aria-busy="true"/);
    assert.match(renderToString(h(CountdownButton, { done: true, doneLabel: "Signed in" }, "Go")), /Signed in/);
    assert.match(renderToString(h(CountdownButton, {}, "Go")), /type="submit"/);
  });
  it("AuthNotice roles; StatusPill; header; badge", () => {
    assert.match(renderToString(h(AuthNotice, { tone: "error" }, "x")), /role="alert"/);
    assert.match(renderToString(h(AuthNotice, { tone: "success" }, "x")), /role="status"/);
    assert.match(renderToString(h(StatusPill, { tone: "ok", live: true }, "Active")), /data-live="true"/);
    assert.match(renderToString(h(AuthHeader, { title: "T", description: "D" })), /<h1/);
    assert.match(renderToString(h(StateBadge, { tone: "danger" }, "i")), /data-tone="danger"/);
  });
});

const FILES = [
  ...readdirSync(new URL("../../components/auth/", import.meta.url)).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => `components/auth/${f}`),
  "lib/auth-ui/otp.ts",
  "app/(dashboard)/dashboard/login/page.tsx",
  "app/(dashboard)/dashboard/accept-invite/page.tsx",
  "app/(platform)/super-admin/login/page.tsx",
  "components/shared/MfaEnrollment.tsx",
  "components/shared/ResetPasswordForm.tsx",
];

describe("static scans", () => {
  const HEX = /(^|[\s"'`:(,])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?=$|[\s"'`;,)])/;
  const RAW = /\b(?:rgba?|hsla?)\(/;
  for (const f of FILES) {
    it(`${f}: no hard-coded colours`, () => {
      const s = src(f).replace(/\/\*[\s\S]*?\*\//g, "");
      assert.equal(HEX.test(s), false, "hex colour");
      assert.equal(RAW.test(s), false, "rgb()/hsl() colour");
      assert.equal(/\b(?:bg|text|border)-(?:white|black)\b/.test(s), false);
    });
    if (f.endsWith(".tsx")) it(`${f}: no inline script/style element`, () => assert.equal(/<script\b|<style\b(?![^>]*nonce)/.test(src(f)), false));
  }
  it("css: reduced-motion block disables animations; targets are >= 44px", () => {
    const c = src("components/auth/auth.css");
    assert.match(c, /prefers-reduced-motion: reduce[\s\S]*animation: none !important/);
    assert.match(c, /\.auth-field__input \{[^}]*height: 3\.5rem/);
    assert.match(c, /\.auth-iconbtn \{[^}]*width: 2\.75rem; height: 2\.75rem/);
    assert.match(c, /\.auth-btn \{[^}]*min-height: 3\.25rem/);
    assert.match(c, /\.auth-otp__cell \{[^}]*height: 3\.75rem/);
  });
  it("shake respects reduced motion", () => assert.match(src("components/auth/useShake.ts"), /prefers-reduced-motion: reduce/));
  it("super admin stays light-only (no dark: variants in console files)", () => {
    for (const f of ["components/auth/ConsoleShell.tsx", "app/(platform)/super-admin/login/page.tsx"]) assert.equal(/\bdark:/.test(src(f)), false);
  });
  it("security behaviour retained: hard navigation, returnTo validation, same endpoints", () => {
    const d = src("app/(dashboard)/dashboard/login/page.tsx");
    assert.match(d, /\/api\/auth\/credentials-login/);
    assert.match(d, /safeReturnTo/);
    assert.match(d, /window\.location\.href/);
    assert.equal(/router\.push/.test(d.replace(/\/\/.*$/gm, "")), false);
    assert.match(d, /mfa_reset/);
    assert.match(d, /mfa_updated/);
    const p = src("app/(platform)/super-admin/login/page.tsx");
    assert.match(p, /\/api\/platform-auth\/credentials-login/);
    assert.match(p, /safePlatformReturnTo/);
    assert.equal(/router\.push\(/.test(p.replace(/\/\/.*$/gm, "")), false);
    assert.match(p, /mfaRequired/);
  });
  it("loading.tsx exists for the tenant auth routes and uses skeletons", () => {
    for (const r of ["app/(dashboard)/dashboard/login", "app/(dashboard)/dashboard/accept-invite", "app/(dashboard)/dashboard/403", "app/(storefront)/forgot-password", "app/(storefront)/reset-password"]) {
      assert.ok(existsSync(new URL(`../../${r}/loading.tsx`, import.meta.url)), r);
      assert.match(src(`${r}/loading.tsx`), /AuthSkeleton/);
    }
  });
  it("hero image is local and under 150 KB; no hero switch left", () => {
    assert.ok(readFileSync(new URL("../../public/images/auth/field.webp", import.meta.url)).length < 150 * 1024);
    assert.equal(/x-search|"hero"/.test(src("components/auth/DashboardAuthShell.tsx")), false);
  });
});

describe("verification round fixes", () => {
  it("disabled primary button fades only the background; the label keeps full opacity and ink colour", () => {
    const css = src("components/auth/auth.css");
    const rule = css.match(/\.auth-btn:disabled \{[^}]*\}/)?.[0] ?? "";
    assert.match(rule, /cursor: not-allowed/);
    assert.match(rule, /opacity: 1/);
    assert.match(rule, /background: color-mix\(in oklab, var\(--au-btn-bg\)/);
    assert.match(rule, /color: color-mix\(in oklab, var\(--foreground\)/);
  });
  it("MFA-required view is one card with one explanation (in the page description), no duplicate 'why' card", () => {
    const v = src("components/dashboard/account/MfaRequiredView.tsx");
    assert.equal(/CardTitle|CardHeader|CardDescription|ShieldCheck/.test(v), false);
    assert.match(v, /controls payments and your subscription/);
    assert.match(v, /MfaEnrollment/);
    assert.match(v, /Manage security on your Account page/);
  });
  it("platform accept-invite page pre-checks the token (dead links never show the password form)", () => {
    assert.match(src("app/(platform)/super-admin/accept-invite/page.tsx"), /isStaffInviteUsable\(token\)/);
    assert.match(src("lib/platform-settings/staff.ts"), /export async function isStaffInviteUsable/);
  });
  it("reset password label fits a 390px field", () => {
    assert.match(src("components/shared/ResetPasswordForm.tsx"), /\+ chars\)/);
  });
});
