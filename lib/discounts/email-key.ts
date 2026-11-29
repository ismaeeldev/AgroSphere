// F-2117: a per-customer coupon limit must not be dodged by a second account on the same mailbox. The key strips the "+tag" and, for Gmail,
// the dots from the local part, so me+2@gmail.com and m.e@googlemail.com both map to me@gmail.com. Used by redemption and the validation pre-check.
export function customerEmailKey(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.trim().toLowerCase().lastIndexOf("@");
  if (at <= 0) return null;
  let local = email.trim().toLowerCase().slice(0, at);
  let domain = email.trim().toLowerCase().slice(at + 1);
  local = local.split("+")[0];
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}
