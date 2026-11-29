import { escapeHtml } from "@/lib/resend";

// Reset / password-changed email bodies (HTML + plain text). The subject never carries the token; the link is the only place it appears.
export const RESET_TTL_MINUTES = 60;
export type ResetAudience = "staff" | "customer" | "platform";

const COPY: Record<ResetAudience, { subject: string; lead: string }> = {
  staff: { subject: "Reset your AgroSphere dashboard password", lead: "We received a request to reset the password for your AgroSphere store dashboard." },
  customer: { subject: "Reset your password", lead: "We received a request to reset the password for your account on this store." },
  platform: { subject: "Reset your AgroSphere platform password", lead: "We received a request to reset the password for your AgroSphere platform (Super Admin) account." },
};

const shell = (inner: string) =>
  `<div style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;max-width:520px;line-height:1.5">${inner}</div>`;

export function buildResetEmail(audience: ResetAudience, url: string): { subject: string; html: string; text: string } {
  const c = COPY[audience];
  const mfa = audience === "platform" ? " Your authenticator code is still required when you sign in." : "";
  const html = shell(
    `<p>${c.lead}</p>` +
      `<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#166534;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Choose a new password</a></p>` +
      `<p style="font-size:13px">Or paste this link into your browser:<br><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>` +
      `<p style="font-size:13px">The link works once and expires in ${RESET_TTL_MINUTES} minutes.${mfa} If you did not ask for this, ignore this email: your password stays unchanged.</p>`,
  );
  const text = `${c.lead}\n\nChoose a new password: ${url}\n\nThe link works once and expires in ${RESET_TTL_MINUTES} minutes.${mfa} If you did not ask for this, ignore this email: your password stays unchanged.\n`;
  return { subject: c.subject, html, text };
}

export function buildPasswordChangedEmail(audience: ResetAudience, signInUrl: string): { subject: string; html: string; text: string } {
  const where = audience === "platform" ? "AgroSphere platform" : audience === "staff" ? "AgroSphere store dashboard" : "store";
  const body = `The password for your ${where} account was just changed using a reset link, and every signed-in session was signed out.`;
  const warn = "If this was not you, request another reset right away and contact your administrator.";
  return {
    subject: "Your password was changed",
    html: shell(`<p>${body}</p><p>${warn}</p><p style="font-size:13px"><a href="${escapeHtml(signInUrl)}">${escapeHtml(signInUrl)}</a></p>`),
    text: `${body}\n\n${warn}\n\n${signInUrl}\n`,
  };
}
