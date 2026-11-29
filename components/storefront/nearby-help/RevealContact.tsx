"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { Loader2, MessageCircle, PhoneCall } from "lucide-react";
import { MASKED_PHONE, REVEAL_RATE_LIMIT_MESSAGE, telHref, whatsappHref, type RevealedContact } from "@/lib/nearby-help/shared";

// Module 10.3 - masked, click-to-reveal contact. Before reveal the DOM holds only the literal placeholder
// (no real digits, never a blurred real value) and no tel:/wa.me href. The real values come only from the
// rate-limited reveal endpoint and replace the masked display in place.
const cache = new Map<string, RevealedContact>(); // in-memory only; lives for the page session

export function useRevealContact(listingId: string) {
  const [contact, setContact] = useState<RevealedContact | null>(cache.get(listingId) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inflight = useRef(false);

  const reveal = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/storefront/field-officers/${encodeURIComponent(listingId)}/reveal-contact`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        const value = { phone: body.phone ?? null, whatsapp: body.whatsapp ?? null } as RevealedContact;
        cache.set(listingId, value);
        setContact(value);
      } else if (res.status === 429) {
        const msg = REVEAL_RATE_LIMIT_MESSAGE;
        setError(msg); toast.error(msg, { duration: TOAST_DURATION.error });
      } else {
        setError("Couldn't reveal contact details. Please try again."); toast.error("Couldn't reveal contact details. Please try again.", { duration: TOAST_DURATION.error });
      }
    } catch {
      setError("Couldn't reveal contact details. Check your connection and try again."); toast.error("Couldn't reveal contact details. Check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, [listingId]);

  return { contact, loading, error, reveal };
}

const actionBase =
  "inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 font-bold shadow-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function RevealContact({
  listingId,
  officerName,
  hasPhone,
  hasWhatsapp,
  ctaLabel,
}: {
  listingId: string;
  officerName: string;
  hasPhone: boolean;
  hasWhatsapp: boolean;
  /** When set, the primary action is a single "Connect Now" style CTA instead of two buttons. */
  ctaLabel?: string;
}) {
  const { contact, loading, error, reveal } = useRevealContact(listingId);
  const waNumber = contact?.whatsapp || contact?.phone || null;

  return (
    <div className="flex flex-col gap-3" data-testid="reveal-contact">
      <div className="flex flex-col gap-2 rounded-2xl border border-border bg-muted/40 p-3">
        {hasPhone && (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-bold uppercase tracking-wider text-muted-foreground">Phone</span>
            <span data-testid="phone-value" className="font-mono font-bold text-foreground">{contact ? contact.phone ?? "Not available" : MASKED_PHONE}</span>
          </div>
        )}
        {hasWhatsapp && (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="font-bold uppercase tracking-wider text-muted-foreground">WhatsApp</span>
            <span data-testid="whatsapp-value" className="font-mono font-bold text-foreground">{contact ? contact.whatsapp ?? "Not available" : MASKED_PHONE}</span>
          </div>
        )}
        {!contact && (
          <button
            type="button"
            onClick={reveal}
            disabled={loading}
            className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-bold text-primary-ink outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {loading ? "Revealing..." : "Tap to reveal"}
          </button>
        )}
        {error && (
          <p role="alert" data-testid="reveal-error" className="text-sm font-medium text-destructive">{error}</p>
        )}
      </div>

      {contact ? (
        <div className="flex flex-col gap-3 sm:flex-row">
          {waNumber && (
            <a href={whatsappHref(waNumber, officerName)} target="_blank" rel="noreferrer" className={`${actionBase} bg-primary text-primary-foreground hover:bg-primary-mid`}>
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
              {ctaLabel ?? "WhatsApp"}
            </a>
          )}
          {contact.phone && (
            <a href={telHref(contact.phone)} className={`${actionBase} border border-border bg-muted text-foreground hover:bg-muted/70`}>
              <PhoneCall className="h-5 w-5" aria-hidden="true" />
              Call
            </a>
          )}
        </div>
      ) : (
        ctaLabel && (
          <button
            type="button"
            onClick={reveal}
            disabled={loading}
            aria-busy={loading}
            className={`${actionBase} bg-primary text-primary-foreground hover:bg-primary-mid disabled:opacity-70`}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {loading ? "Revealing..." : ctaLabel}
          </button>
        )
      )}
    </div>
  );
}
