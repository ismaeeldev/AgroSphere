"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, BadgeCheck, Loader2, Lock, ShieldAlert, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { TOAST_DURATION } from "@/lib/toasts";
import { removeCartItemAction, updateCartItemQuantityAction } from "@/app/(storefront)/cart/actions";
import { attemptKeyFor, checkoutFingerprint, clearAttemptKey } from "@/lib/checkout/attempt-key";
import {
  APPLICATOR_LICENSE_MAX_LENGTH,
  IDEMPOTENCY_HEADER,
  parseShippingAddress,
  type ShippingAddress,
  type ShippingAddressField,
  type ShippingFieldErrors,
  type StockConflictItem,
} from "@/lib/checkout/shared";
import { CheckoutSummary, FOCUS_RING, type DiscountState, type SummaryLine } from "./CheckoutSummary";

// ============================================================================================
// Module 7.6 (SRS 4.3.4) — the /checkout page's client half.
//
// Layout (UI Reference): lg:grid-cols-3 — summary sidebar lg:col-span-1, sticky; form lg:col-span-2.
// Below lg the summary renders ABOVE the form (it is first in DOM order; lg:order-last moves it to
// the right-hand column on desktop).
//
// PAY NOW / DOUBLE-SUBMIT: the very first statements of submit() are synchronous — an in-flight ref
// check-and-set and `button.disabled = true` written straight to the DOM — BEFORE any React state
// update, validation or await. A second click (or Enter) landing in the same frame finds the ref
// already set / the button already disabled, so at most ONE request is ever sent. The button is
// re-enabled only when a request RETURNS an error (or client validation stops it); never while a
// request is pending, and never after success (the page navigates away).
//
// IDEMPOTENCY-KEY: lib/checkout/attempt-key.ts — same cart+code => same key (safe retry), any cart
// change => new key.
// ============================================================================================

export type CheckoutLineProp = SummaryLine & { requiresApplicatorCredential: boolean };

type Props = {
  lines: CheckoutLineProp[];
  currency: string;
  initialAddress: ShippingAddress;
  removedProductNames: string[];
};

type Field = { name: ShippingAddressField; label: string; autoComplete: string; optional?: boolean; type?: string; inputMode?: "tel" | "text"; span?: 2 };

const ADDRESS_FIELDS: Field[] = [
  { name: "fullName", label: "Full name", autoComplete: "name", span: 2 },
  { name: "phone", label: "Phone number", autoComplete: "tel", type: "tel", inputMode: "tel", span: 2 },
  { name: "line1", label: "Street address or farm name", autoComplete: "address-line1", span: 2 },
  { name: "line2", label: "Address line 2", autoComplete: "address-line2", optional: true, span: 2 },
  { name: "city", label: "Town / city", autoComplete: "address-level2" },
  { name: "region", label: "State / province", autoComplete: "address-level1", optional: true },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code", optional: true },
  { name: "country", label: "Country", autoComplete: "country-name" },
];

const INPUT_CLASS = `h-11 w-full rounded-lg border border-input bg-background px-3 text-base placeholder:text-muted-foreground aria-invalid:border-destructive disabled:opacity-50 sm:text-sm ${FOCUS_RING}`;

export function CheckoutView({ lines: initialLines, currency, initialAddress, removedProductNames }: Props) {
  const router = useRouter();
  const [lines, setLines] = useState(initialLines);
  const [address, setAddress] = useState<ShippingAddress>(initialAddress);
  const [fieldErrors, setFieldErrors] = useState<ShippingFieldErrors>({});
  const [license, setLicense] = useState("");
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Record<string, StockConflictItem>>({});
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [discount, setDiscount] = useState<DiscountState>({ kind: "idle", error: null });
  const [discountInput, setDiscountInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const payButtonRef = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLElement>(null);

  const needsLicense = lines.some((l) => l.requiresApplicatorCredential);
  const hasConflicts = Object.keys(conflicts).length > 0;
  const licenseMissing = needsLicense && license.trim() === "";
  const blocked = lines.length === 0 || hasConflicts || licenseMissing || busyLineId !== null || discount.kind === "applying";
  const appliedCode = discount.kind === "applied" ? discount.code : null;

  const blockedReason = useMemo(() => {
    if (hasConflicts) return "Update the highlighted items in your order summary to continue.";
    if (licenseMissing) return "Enter your applicator license reference to continue.";
    return null;
  }, [hasConflicts, licenseMissing]);

  // ---- Discount (validate only) ---------------------------------------------------------
  const validateCode = useCallback(async (code: string): Promise<DiscountState> => {
    try {
      const res = await fetch("/api/storefront/checkout/validate-discount", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => null);
      if (body?.valid === true) return { kind: "applied", code: body.code, amountOff: Number(body.amountOff) };
      return { kind: "idle", error: typeof body?.message === "string" ? body.message : "We couldn't check that code. Please try again." };
    } catch {
      return { kind: "idle", error: "We couldn't check that code — check your connection and try again." };
    }
  }, []);

  const applyDiscount = async () => {
    const code = discountInput.trim();
    if (!code || discount.kind === "applying") return;
    setDiscount({ kind: "applying" });
    setDiscount(await validateCode(code));
  };

  const removeDiscount = () => {
    setDiscount({ kind: "idle", error: null });
  };

  // After any cart change, an applied code's amount (or eligibility) may have changed — re-check it.
  const revalidateAppliedCode = useCallback(
    async (code: string | null) => {
      if (!code) return;
      const next = await validateCode(code);
      setDiscount(next);
      if (next.kind === "idle") setDiscountInput(code);
    },
    [validateCode]
  );

  // ---- Stock-conflict resolution (per line) ---------------------------------------------
  const adjustLine = async (productId: string, quantity: number) => {
    if (quantity < 1) return;
    setBusyLineId(productId);
    try {
      const result = await updateCartItemQuantityAction(productId, quantity);
      if (!result.ok) {
        if (result.error === "not_available" || result.error === "out_of_stock") {
          setConflicts((c) => ({
            ...c,
            [productId]: { productId, available: 0, requested: quantity, reason: result.error === "not_available" ? "unavailable" : undefined },
          }));
        }
        toast.error(result.message, { duration: TOAST_DURATION.error });
        return;
      }
      setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, quantity: result.quantity, stock: result.maxAvailable } : l)));
      setConflicts((c) => {
        const next = { ...c };
        if (result.quantity <= result.maxAvailable) delete next[productId];
        else next[productId] = { productId, available: result.maxAvailable, requested: result.quantity };
        return next;
      });
      router.refresh(); // navbar cart badge
      void revalidateAppliedCode(appliedCode);
    } catch {
      toast.error("We couldn't update that item — check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setBusyLineId(null);
    }
  };

  const removeLine = async (productId: string) => {
    setBusyLineId(productId);
    try {
      const { removed } = await removeCartItemAction(productId);
      if (!removed) {
        toast.error("We couldn't remove that item. Please try again.", { duration: TOAST_DURATION.error });
        return;
      }
      setLines((ls) => ls.filter((l) => l.productId !== productId));
      setConflicts((c) => {
        const next = { ...c };
        delete next[productId];
        return next;
      });
      router.refresh();
      void revalidateAppliedCode(appliedCode);
    } catch {
      toast.error("We couldn't remove that item — check your connection and try again.", { duration: TOAST_DURATION.error });
    } finally {
      setBusyLineId(null);
    }
  };

  // ---- Pay Now --------------------------------------------------------------------------
  // submit() writes `disabled = true` straight to the DOM (synchronous double-submit guard), which
  // React does not know about. After EVERY render, re-assert the DOM attribute to exactly what React
  // rendered — otherwise, e.g. after an insufficient_stock error, React's `disabled` prop stays true
  // (submitting -> blocked), React sees "no change" and never re-applies it, and a manual
  // `disabled = false` would leave Pay Now clickable during an unresolved stock conflict.
  const payDisabled = submitting || blocked;
  useLayoutEffect(() => {
    if (payButtonRef.current && !inFlightRef.current) payButtonRef.current.disabled = payDisabled;
  });
  const [, forceRender] = useState(0);
  const reEnable = () => {
    inFlightRef.current = false;
    setSubmitting(false);
    forceRender((n) => n + 1); // guarantees a render (and the layout-effect re-sync) even if no other state changed
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // FIRST, synchronously, before anything else: claim the attempt and disable the button in the
    // DOM itself. Nothing below this line can run twice for one click burst.
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (payButtonRef.current) payButtonRef.current.disabled = true;
    setSubmitting(true);
    setFormError(null);

    if (blocked) {
      reEnable();
      return;
    }
    const parsed = parseShippingAddress(address);
    if (!parsed.ok) {
      setFieldErrors(parsed.fieldErrors);
      const first = ADDRESS_FIELDS.find((f) => parsed.fieldErrors[f.name]);
      if (first) document.getElementById(`ship-${first.name}`)?.focus();
      reEnable();
      return;
    }
    setFieldErrors({});

    const idempotencyKey = attemptKeyFor(checkoutFingerprint(lines, appliedCode));
    let res: Response;
    let body: Record<string, unknown> | null;
    try {
      res = await fetch("/api/storefront/checkout/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json", [IDEMPOTENCY_HEADER]: idempotencyKey },
        body: JSON.stringify({
          shippingAddress: parsed.data,
          applicatorLicenseRef: needsLicense ? license.trim() : undefined,
          discountCode: appliedCode ?? undefined,
        }),
      });
      body = await res.json().catch(() => null);
    } catch {
      // Network failure: the request may or may not have reached the server. Retrying is safe — the
      // cart is unchanged, so the SAME Idempotency-Key is resent and a success can't be duplicated.
      setFormError("We couldn't reach the store. Check your connection and press Pay Now again — you won't be charged twice.");
      reEnable();
      return;
    }

    if (res.ok && body && typeof body.checkoutUrl === "string") {
      clearAttemptKey();
      // Leave the button disabled + spinning: we are navigating away.
      window.location.assign(body.checkoutUrl);
      return;
    }

    const error = typeof body?.error === "string" ? body.error : "internal_error";
    const message = typeof body?.message === "string" ? body.message : "Something went wrong. Please try again.";
    if (error === "insufficient_stock" && Array.isArray(body?.items)) {
      const map: Record<string, StockConflictItem> = {};
      for (const item of body.items as StockConflictItem[]) map[item.productId] = item;
      setConflicts(map);
      setLines((ls) => ls.map((l) => (map[l.productId] ? { ...l, stock: map[l.productId].available } : l)));
      summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      summaryRef.current?.focus({ preventScroll: true });
    } else if (error === "applicator_credential_required") {
      setLicenseError(message);
      document.getElementById("applicator-license")?.focus();
    } else if (error === "validation_error" && body?.fieldErrors && typeof body.fieldErrors === "object") {
      setFieldErrors(body.fieldErrors as ShippingFieldErrors);
      setFormError(message);
    } else if (error === "discount_invalid") {
      setDiscount({ kind: "idle", error: message });
      if (appliedCode) setDiscountInput(appliedCode);
      setFormError(`${message}. Remove the code or try another to continue.`);
    } else if (error === "unauthorized") {
      window.location.assign("/login?returnTo=/checkout");
      return;
    } else if (error === "invalid_origin") {
      setFormError("Your request was blocked for security reasons. Refresh the page and try again.");
    } else {
      setFormError(message);
    }
    reEnable();
  };

  if (lines.length === 0) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-xl border bg-card p-8 text-center shadow-sm">
        <ShoppingCart className="size-10 text-muted-foreground" aria-hidden="true" />
        <h1 className="text-xl font-semibold">Your cart is empty</h1>
        <p className="text-sm text-muted-foreground">Add a product to your cart, then come back here to check out.</p>
        <Link
          href="/products"
          className={`inline-flex min-h-11 items-center rounded-lg bg-[color:var(--primary)] px-5 text-sm font-semibold text-primary-foreground hover:opacity-90 ${FOCUS_RING}`}
        >
          Browse products
        </Link>
      </div>
    );
  }

  const setField = (name: ShippingAddressField, value: string) => {
    setAddress((a) => ({ ...a, [name]: value }));
    if (fieldErrors[name]) setFieldErrors((f) => ({ ...f, [name]: undefined }));
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:gap-8">
      {/* Summary first in the DOM => ABOVE the form below lg; lg:order-last => right column. */}
      <aside className="lg:order-last lg:col-span-1">
        <div className="lg:sticky lg:top-24">
          <CheckoutSummary
            ref={summaryRef}
            lines={lines}
            currency={currency}
            conflicts={conflicts}
            busyLineId={busyLineId}
            locked={submitting}
            onAdjust={adjustLine}
            onRemove={removeLine}
            discount={discount}
            discountInput={discountInput}
            onDiscountInput={(v) => {
              setDiscountInput(v);
              if (discount.kind === "idle" && discount.error) setDiscount({ kind: "idle", error: null });
            }}
            onApplyDiscount={applyDiscount}
            onRemoveDiscount={removeDiscount}
          />
        </div>
      </aside>

      <form onSubmit={submit} noValidate className="flex flex-col gap-6 lg:col-span-2" aria-describedby={formError ? "checkout-form-error" : undefined}>
        {removedProductNames.length > 0 && (
          <p role="status" className="rounded-lg border bg-muted/50 px-4 py-3 text-sm">
            {removedProductNames.join(", ")} {removedProductNames.length === 1 ? "is" : "are"} no longer available and{" "}
            {removedProductNames.length === 1 ? "was" : "were"} removed from your cart.
          </p>
        )}

        <section aria-labelledby="shipping-heading" className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-6">
          <h2 id="shipping-heading" className="text-base font-semibold">
            Shipping details
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Where should we deliver your order?</p>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {ADDRESS_FIELDS.map((f) => {
              const err = fieldErrors[f.name];
              return (
                <div key={f.name} className={f.span === 2 ? "sm:col-span-2" : undefined}>
                  <label htmlFor={`ship-${f.name}`} className="text-sm font-medium">
                    {f.label}
                    {f.optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
                  </label>
                  <input
                    id={`ship-${f.name}`}
                    name={f.name}
                    type={f.type ?? "text"}
                    inputMode={f.inputMode}
                    autoComplete={`shipping ${f.autoComplete}`}
                    value={address[f.name] ?? ""}
                    onChange={(e) => setField(f.name, e.target.value)}
                    required={!f.optional}
                    disabled={submitting}
                    aria-invalid={err ? true : undefined}
                    aria-describedby={err ? `ship-${f.name}-error` : undefined}
                    className={`mt-1.5 ${INPUT_CLASS}`}
                  />
                  {err && (
                    <p id={`ship-${f.name}-error`} className="mt-1 text-sm text-destructive">
                      {err}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {needsLicense && (
          <section aria-labelledby="license-heading" className="rounded-xl border bg-card p-4 text-card-foreground shadow-sm sm:p-6">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 id="license-heading" className="text-base font-semibold">
                  Applicator license
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  This product requires a valid applicator license to purchase, per regulatory requirements. Enter the
                  reference number shown on your license — the store keeps it on record with this order.
                </p>
                <ul className="mt-2 text-sm text-muted-foreground">
                  {lines
                    .filter((l) => l.requiresApplicatorCredential)
                    .map((l) => (
                      <li key={l.productId} className="flex items-center gap-1.5">
                        <BadgeCheck className="size-3.5 shrink-0" aria-hidden="true" />
                        {l.name}
                      </li>
                    ))}
                </ul>
                <label htmlFor="applicator-license" className="mt-4 block text-sm font-medium">
                  License reference number
                </label>
                <input
                  id="applicator-license"
                  value={license}
                  onChange={(e) => {
                    setLicense(e.target.value);
                    if (licenseError) setLicenseError(null);
                  }}
                  maxLength={APPLICATOR_LICENSE_MAX_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. APL-2024-88213"
                  required
                  disabled={submitting}
                  aria-invalid={licenseError ? true : undefined}
                  aria-describedby={licenseError ? "applicator-license-error" : undefined}
                  className={`mt-1.5 ${INPUT_CLASS}`}
                />
                {licenseError && (
                  <p id="applicator-license-error" role="alert" className="mt-1 text-sm text-destructive">
                    {licenseError}
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        <div className="flex flex-col gap-3">
          {formError && (
            <p id="checkout-form-error" role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {formError}
            </p>
          )}
          <button
            ref={payButtonRef}
            type="submit"
            disabled={payDisabled}
            aria-describedby={blockedReason ? "pay-blocked-reason" : undefined}
            className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[color:var(--primary)] px-6 text-base font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            {submitting ? (
              <>
                <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                Setting up secure payment…
              </>
            ) : (
              <>
                <Lock className="size-4" aria-hidden="true" />
                Pay Now
              </>
            )}
          </button>
          {blockedReason ? (
            <p id="pay-blocked-reason" className="text-center text-sm text-muted-foreground">
              {blockedReason}
            </p>
          ) : (
            <p className="text-center text-xs text-muted-foreground">
              You&apos;ll confirm payment on the next step. Tax is calculated there.
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
