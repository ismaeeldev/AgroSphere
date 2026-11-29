// F-1672: abuse-report tickets (public /report form prefixes the message) get a 48-hour calendar first-response clock.
export const ABUSE_PREFIX_RE = /^\[Abuse report\]/i;
export const ABUSE_SLA_MS = 48 * 3_600_000;
export function isAbuseReport(message: string): boolean { return ABUSE_PREFIX_RE.test(message.trim()); }
export function abuseDeadline(now: Date = new Date()): Date { return new Date(now.getTime() + ABUSE_SLA_MS); }
