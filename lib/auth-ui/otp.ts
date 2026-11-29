// Pure, DOM-free logic behind components/auth/OtpInput.tsx (segmented 6-digit TOTP entry). Kept framework-free so paste, backspace
// and auto-advance behaviour is unit-testable without a browser.

export const OTP_LENGTH = 6;

/** Keeps digits only (Unicode digits and spaces/dashes from a pasted "123 456" / "123-456" are dropped), capped at `max`. */
export function sanitizeDigits(raw: string, max = OTP_LENGTH): string {
  return raw.replace(/\D/g, "").slice(0, max);
}

/** The value as a fixed-size array of single characters ("" for empty cells). */
export function toCells(value: string, length = OTP_LENGTH): string[] {
  const v = sanitizeDigits(value, length);
  return Array.from({ length }, (_, i) => v[i] ?? "");
}

export type OtpEdit = { value: string; focus: number };

/** Typing / pasting / autofill into cell `index`: a single digit replaces the cell, several digits fill forward from it. */
export function otpInput(value: string, index: number, raw: string, length = OTP_LENGTH): OtpEdit {
  const digits = sanitizeDigits(raw, length);
  const cells = toCells(value, length);
  // The value is always a leading run: a cell past the end of it is written at the end instead (no holes).
  index = Math.min(index, cells.join("").length);
  if (digits.length === 0) return { value: cells.join(""), focus: index };
  // A full code (autofill / paste into any cell) always replaces the whole value.
  if (digits.length >= length) return { value: digits.slice(0, length), focus: length - 1 };
  let at = index;
  for (const d of digits) {
    if (at >= length) break;
    cells[at] = d;
    at++;
  }
  // Typing into the middle never leaves a hole: collapse to the leading run of filled cells.
  const joined = cells.join("");
  const lead = joined.length - joined.replace(/^\d+/, "").length;
  const next = Math.min(at, length - 1);
  return { value: joined.slice(0, Math.max(lead, at)), focus: next };
}

/** Backspace in cell `index`: clears a filled cell in place, or steps back and clears the previous one when it is already empty. */
export function otpBackspace(value: string, index: number, length = OTP_LENGTH): OtpEdit {
  const cells = toCells(value, length);
  if (cells[index]) {
    cells[index] = "";
    return { value: cells.join("").replace(/\D+$/, ""), focus: index };
  }
  const prev = Math.max(0, index - 1);
  cells[prev] = "";
  return { value: cells.slice(0, prev).join(""), focus: prev };
}

/** Delete key: clears the current cell, focus stays. */
export function otpDelete(value: string, index: number, length = OTP_LENGTH): OtpEdit {
  const cells = toCells(value, length);
  cells[index] = "";
  return { value: cells.slice(0, index).join(""), focus: index };
}

/** Arrow / Home / End navigation target, clamped to the group. */
export function otpMoveFocus(index: number, key: string, length = OTP_LENGTH): number | null {
  if (key === "ArrowLeft") return Math.max(0, index - 1);
  if (key === "ArrowRight") return Math.min(length - 1, index + 1);
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

export const isOtpComplete = (value: string, length = OTP_LENGTH) => sanitizeDigits(value, length).length === length;
