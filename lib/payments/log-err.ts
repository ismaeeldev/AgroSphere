import { logger } from "@/lib/logger";

/**
 * Safe error logging for payment code. A StripeError carries the raw request id, headers and sometimes
 * the request body; logging the whole object leaks that into server logs. Only the type, code and
 * message are emitted.
 */
export function describeErr(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { type?: unknown; code?: unknown; name?: unknown; message?: unknown };
    const kind = typeof e.type === "string" ? e.type : typeof e.name === "string" ? e.name : "Error";
    const code = typeof e.code === "string" || typeof e.code === "number" ? String(e.code) : "-";
    const message = typeof e.message === "string" ? e.message.slice(0, 300) : "";
    return `${kind}/${code}: ${message}`;
  }
  return String(err).slice(0, 300);
}

export function logErr(tag: string, err: unknown): void {
  logger.error("payment_error", { message: `${tag} ${describeErr(err)}` });
}

/** Structured, redacting logger for payment/Stripe code (one JSON line; replaces raw console.* calls). */
export const payLog = {
  info: (message: string) => logger.info("payment", { message }),
  warn: (message: string) => logger.warn("payment", { message }),
  error: (message: string) => logger.error("payment", { message }),
};
