"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { CharCount } from "@/components/dashboard/forms/CharCount";
import { StaleEditBanner, isStaleEdit } from "@/components/dashboard/forms/StaleEditBanner";
import { localDateKey } from "@/lib/tz";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormFooter, FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { ANNOUNCEMENT_MAX, CLOSED_MESSAGE_MAX, LEAD_TIME_MAX, POLICY_TEXT_MAX, DEALER_LICENCE_ISSUER_MAX, DEALER_LICENCE_NO_MAX, LEGAL_ADDRESS_MAX, LEGAL_NAME_MAX, TAX_ID_MAX, parsePolicyInput } from "@/lib/store-policies/shared";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

type Form = { deliveryLeadTime: string; minimumOrderAmount: string; shippingPolicy: string; returnsPolicy: string; returnWindowDays: string; customerCancelAfterPayment: string; holdNewReviews: string; country: string; taxId: string; legalName: string; legalAddress: string; dealerLicenceNo: string; dealerLicenceIssuer: string; dealerLicenceExpiry: string; announcementText: string; announcementLink: string; announcementEndsAt: string; storeClosedMessage: string; privacyPolicy: string; termsPolicy: string };
const EMPTY: Form = { deliveryLeadTime: "", minimumOrderAmount: "", shippingPolicy: "", returnsPolicy: "", returnWindowDays: "", customerCancelAfterPayment: "yes", holdNewReviews: "no", country: "", taxId: "", legalName: "", legalAddress: "", dealerLicenceNo: "", dealerLicenceIssuer: "", dealerLicenceExpiry: "", announcementText: "", announcementLink: "", announcementEndsAt: "", storeClosedMessage: "", privacyPolicy: "", termsPolicy: "" };

// SF2 (requirement added by decision): shipping and policy settings. Shown on product pages, cart, checkout, the invoice and /returns.
export function StorePoliciesCard() {
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saved, setSaved] = useState<Form>(EMPTY);
  const [clientErrors, setErrors] = useState<Record<string, string>>({});
  const server = useFormErrors();
  const errors: Record<string, string | undefined> = { ...server.fields, ...clientErrors };
  const dirty = (Object.keys(EMPTY) as (keyof Form)[]).some((k) => form[k] !== saved[k]);
  const savingRef = useRef(false);
  const [version, setVersion] = useState<string | null>(null); // optimistic-concurrency token of the values this form was loaded from
  const [timezone, setTimezone] = useState("UTC");
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/dashboard/settings/policies");
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (cancelled) return;
        const next: Form = {
          deliveryLeadTime: body.deliveryLeadTime ?? "",
          minimumOrderAmount: body.minimumOrderAmount == null ? "" : String(body.minimumOrderAmount),
          shippingPolicy: body.shippingPolicy ?? "",
          returnsPolicy: body.returnsPolicy ?? "",
          returnWindowDays: body.returnWindowDays == null ? "" : String(body.returnWindowDays),
          customerCancelAfterPayment: body.customerCancelAfterPayment === false ? "no" : "yes",
          holdNewReviews: body.holdNewReviews === true ? "yes" : "no",
          country: body.country ?? "",
          taxId: body.taxId ?? "",
          legalName: body.legalName ?? "",
          legalAddress: body.legalAddress ?? "",
          dealerLicenceNo: body.dealerLicenceNo ?? "",
          dealerLicenceIssuer: body.dealerLicenceIssuer ?? "",
          dealerLicenceExpiry: body.dealerLicenceExpiry ? String(body.dealerLicenceExpiry).slice(0, 10) : "",
          announcementText: body.announcementText ?? "",
          announcementLink: body.announcementLink ?? "",
          // The stored instant is the end of the chosen day in the STORE'S timezone, so show the date in that zone (not the UTC date).
          announcementEndsAt: body.announcementEndsAt ? localDateKey(new Date(body.announcementEndsAt), body.timezone ?? "UTC") : "",
          storeClosedMessage: body.storeClosedMessage ?? "",
          privacyPolicy: body.privacyPolicy ?? "",
          termsPolicy: body.termsPolicy ?? "",
        };
        setForm(next);
        setSaved(next);
        setVersion(typeof body.version === "string" ? body.version : null);
        setTimezone(typeof body.timezone === "string" ? body.timezone : "UTC");
        setLoadFailed(false);
      } catch (err) {
        // Never show a blank form after a failed load: saving it would wipe the stored policies.
        if (!cancelled) setLoadFailed(true);
        toast.error(apiErrorMessage(err, "Could not load your shipping and policy settings."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const set = (k: keyof Form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    server.clearField(k);
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void save(false);
  }

  async function save(overwrite: boolean) {
    if (savingRef.current) return;
    const check = parsePolicyInput(form, timezone);
    if (!check.ok) {
      setErrors({ [check.field]: check.message });
      server.setFormError(check.message); // visible near the Save bar (the field itself can be far off-screen in this long form)
      requestAnimationFrame(() => (document.querySelector('[aria-invalid="true"]') as HTMLElement | null)?.focus());
      return;
    }
    setErrors({});
    server.clear();
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/settings/policies", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(overwrite || !version ? form : { ...form, expectedVersion: version }) });
      const body = await res.json().catch(() => null);
      if (isStaleEdit(res.status, body)) {
        setStale(true);
        return;
      }
      if (!res.ok) throw parseApiError(body);
      setStale(false);
      if (typeof body?.version === "string") setVersion(body.version);
      setSaved(form);
      server.setFormError(null);
      toast.success("Shipping and policy settings saved. Your storefront will show them shortly.");
    } catch (err) {
      server.apply(err);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <FormSectionCard
      id="store-policies"
      title="Shipping, returns and tax"
      description="Shown to customers on product pages, the cart, checkout and your returns page. The minimum order is enforced at checkout. The tax ID is printed on invoices."
    >
      {loading ? (
        <Skeleton className="h-72 w-full" />
      ) : loadFailed ? (
        <div role="alert" className="flex flex-col items-start gap-3 text-sm">
          <p className="text-destructive">Your shipping and policy settings could not be loaded. Check your connection and try again.</p>
          <Button type="button" variant="outline" className={FOCUS_RING} onClick={() => { setLoading(true); setLoadFailed(false); setAttempt((n) => n + 1); }}>
            Retry
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="pol-lead" label="Delivery time (optional)" error={errors.deliveryLeadTime} hint="e.g. Delivered in 2 to 4 working days">
              <Input id="pol-lead" value={form.deliveryLeadTime} maxLength={LEAD_TIME_MAX} onChange={(e) => set("deliveryLeadTime", e.target.value)} aria-invalid={!!errors.deliveryLeadTime} aria-describedby={errors.deliveryLeadTime ? "pol-lead-error" : undefined} className={FOCUS_RING} />
            </Field>
            <Field id="pol-min" label="Minimum order amount (optional)" error={errors.minimumOrderAmount} hint="Before tax. Leave empty for no minimum.">
              <Input id="pol-min" inputMode="decimal" value={form.minimumOrderAmount} onChange={(e) => set("minimumOrderAmount", e.target.value)} placeholder="0.00" aria-invalid={!!errors.minimumOrderAmount} aria-describedby={errors.minimumOrderAmount ? "pol-min-error" : undefined} className={cn("font-mono text-sm tabular-nums", FOCUS_RING)} />
            </Field>
          </div>
          <Field id="pol-ship" count={{ value: form.shippingPolicy, max: POLICY_TEXT_MAX }} label="Shipping policy (optional)" error={errors.shippingPolicy}>
            <Textarea id="pol-ship" rows={4} value={form.shippingPolicy} maxLength={POLICY_TEXT_MAX} onChange={(e) => set("shippingPolicy", e.target.value)} aria-invalid={!!errors.shippingPolicy} aria-describedby={errors.shippingPolicy ? "pol-ship-error" : undefined} className={FOCUS_RING} />
          </Field>
          <Field id="pol-ret" count={{ value: form.returnsPolicy, max: POLICY_TEXT_MAX }} label="Returns policy (optional)" error={errors.returnsPolicy} hint="Leave empty and customers cannot request returns online; they are told to contact you.">
            <Textarea id="pol-ret" rows={4} value={form.returnsPolicy} maxLength={POLICY_TEXT_MAX} onChange={(e) => set("returnsPolicy", e.target.value)} aria-invalid={!!errors.returnsPolicy} aria-describedby={errors.returnsPolicy ? "pol-ret-error" : undefined} className={FOCUS_RING} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="pol-window" label="Return window in days (optional)" error={errors.returnWindowDays} hint="Customers can request a return within this many days of ordering. 0 turns requests off. Empty means 14 days when a returns policy is set.">
              <Input id="pol-window" inputMode="numeric" value={form.returnWindowDays} onChange={(e) => set("returnWindowDays", e.target.value)} placeholder="14" aria-invalid={!!errors.returnWindowDays} aria-describedby={errors.returnWindowDays ? "pol-window-error" : undefined} className={cn("font-mono text-sm tabular-nums", FOCUS_RING)} />
            </Field>
            <Field id="pol-cancel" label="Customers can cancel a paid order themselves" hint="A cancel after payment is refunded in full but Stripe keeps its processing fee, which comes out of your pocket. Choose No to make customers contact you or request a return instead.">
              <select id="pol-cancel" value={form.customerCancelAfterPayment} onChange={(e) => set("customerCancelAfterPayment", e.target.value)} className={cn("h-11 w-full cursor-pointer rounded-xl border border-border/80 bg-background px-3 text-sm font-medium shadow-2xs transition-colors duration-150 hover:border-border motion-reduce:transition-none", FOCUS_RING)}>
                <option value="yes">Yes (default)</option>
                <option value="no">No</option>
              </select>
            </Field>
            <Field id="pol-hold" label="Hold new reviews for my approval" hint="Off (default): reviews appear straight away. On: each new review stays hidden until you restore it in Reviews.">
              <select id="pol-hold" value={form.holdNewReviews} onChange={(e) => set("holdNewReviews", e.target.value)} className={cn("h-11 w-full cursor-pointer rounded-xl border border-border/80 bg-background px-3 text-sm font-medium shadow-2xs transition-colors duration-150 hover:border-border motion-reduce:transition-none", FOCUS_RING)}>
                <option value="no">No, publish immediately (default)</option>
                <option value="yes">Yes, hold for approval</option>
              </select>
            </Field>
            <Field id="pol-country" label="Store country" error={errors.country} hint="Set this BEFORE you connect Stripe: Stripe fixes the payout country when the account is created and it cannot be changed afterwards.">
              <Input id="pol-country" value={form.country} maxLength={60} onChange={(e) => set("country", e.target.value)} placeholder="e.g. Kenya or KE" aria-invalid={!!errors.country} aria-describedby={errors.country ? "pol-country-error" : undefined} className={FOCUS_RING} />
            </Field>
            <Field id="pol-tax" label="Tax ID / GST number (optional)" error={errors.taxId} hint="Printed on invoices and credit notes.">
              <Input id="pol-tax" value={form.taxId} maxLength={TAX_ID_MAX} onChange={(e) => set("taxId", e.target.value)} aria-invalid={!!errors.taxId} aria-describedby={errors.taxId ? "pol-tax-error" : undefined} className={cn("font-mono text-sm", FOCUS_RING)} />
            </Field>
          </div>
          <Field id="pol-legal-name" label="Legal business name (optional)" error={errors.legalName} hint="The registered name printed as the seller on invoices and credit notes.">
            <Input id="pol-legal-name" value={form.legalName} maxLength={LEGAL_NAME_MAX} onChange={(e) => set("legalName", e.target.value)} aria-invalid={!!errors.legalName} aria-describedby={errors.legalName ? "pol-legal-name-error" : undefined} className={FOCUS_RING} />
          </Field>
          <Field id="pol-legal-address" label="Registered address (optional)" error={errors.legalAddress} hint="Printed under the seller name on invoices and credit notes. Many tax authorities require it.">
            <Textarea id="pol-legal-address" rows={3} value={form.legalAddress} maxLength={LEGAL_ADDRESS_MAX} onChange={(e) => set("legalAddress", e.target.value)} aria-invalid={!!errors.legalAddress} aria-describedby={errors.legalAddress ? "pol-legal-address-error" : undefined} className={FOCUS_RING} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="pol-lic-no" label="Dealer licence number (optional)" error={errors.dealerLicenceNo} hint="Your pesticide or seed dealer licence. Shown in the storefront footer and on invoices.">
              <Input id="pol-lic-no" value={form.dealerLicenceNo} maxLength={DEALER_LICENCE_NO_MAX} onChange={(e) => set("dealerLicenceNo", e.target.value)} aria-invalid={!!errors.dealerLicenceNo} aria-describedby={errors.dealerLicenceNo ? "pol-lic-no-error" : undefined} className={cn("font-mono text-sm", FOCUS_RING)} />
            </Field>
            <Field id="pol-lic-issuer" label="Issued by (optional)" error={errors.dealerLicenceIssuer} hint="The authority that issued it.">
              <Input id="pol-lic-issuer" value={form.dealerLicenceIssuer} maxLength={DEALER_LICENCE_ISSUER_MAX} onChange={(e) => set("dealerLicenceIssuer", e.target.value)} aria-invalid={!!errors.dealerLicenceIssuer} aria-describedby={errors.dealerLicenceIssuer ? "pol-lic-issuer-error" : undefined} className={FOCUS_RING} />
            </Field>
            <Field id="pol-lic-exp" label="Valid until (optional)" error={errors.dealerLicenceExpiry} hint="After this date restricted-use products can no longer be bought.">
              <Input id="pol-lic-exp" type="date" value={form.dealerLicenceExpiry} onChange={(e) => set("dealerLicenceExpiry", e.target.value)} aria-invalid={!!errors.dealerLicenceExpiry} aria-describedby={errors.dealerLicenceExpiry ? "pol-lic-exp-error" : undefined} className={cn("font-mono text-sm", FOCUS_RING)} />
            </Field>
          </div>
          <div className="mt-2 border-t border-border/70 pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/90">Announcement bar and closed notice</h3>
          </div>
          <Field id="pol-ann" label="Announcement (optional)" error={errors.announcementText} hint="One line above every storefront page. Only write what is true: a real offer, delivery change or holiday closure.">
            <Input id="pol-ann" maxLength={ANNOUNCEMENT_MAX} value={form.announcementText} onChange={(e) => set("announcementText", e.target.value)} aria-invalid={!!errors.announcementText} aria-describedby={errors.announcementText ? "pol-ann-error" : undefined} className={FOCUS_RING} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pol-annlink" label="Announcement link (optional)" error={errors.announcementLink} hint="A path like /products or an https:// address.">
            <Input id="pol-annlink" maxLength={300} value={form.announcementLink} onChange={(e) => set("announcementLink", e.target.value)} aria-invalid={!!errors.announcementLink} aria-describedby={errors.announcementLink ? "pol-annlink-error" : undefined} className={cn("font-mono text-sm", FOCUS_RING)} />
          </Field>
          <Field id="pol-annend" label="Ends on (optional)" error={errors.announcementEndsAt} hint={`The bar stays up through the end of this date (${timezone}), then disappears by itself.`}>
            <Input id="pol-annend" type="date" value={form.announcementEndsAt} onChange={(e) => set("announcementEndsAt", e.target.value)} aria-invalid={!!errors.announcementEndsAt} aria-describedby={errors.announcementEndsAt ? "pol-annend-error" : undefined} className={cn("font-mono text-sm", FOCUS_RING)} />
          </Field>
          </div>
          <Field id="pol-closed" label="Store closed message (optional)" error={errors.storeClosedMessage} hint="When filled in, customers can browse but checkout is refused and this notice replaces the announcement. Clear it to reopen.">
            <Input id="pol-closed" maxLength={CLOSED_MESSAGE_MAX} value={form.storeClosedMessage} onChange={(e) => set("storeClosedMessage", e.target.value)} aria-invalid={!!errors.storeClosedMessage} aria-describedby={errors.storeClosedMessage ? "pol-closed-error" : undefined} className={FOCUS_RING} />
          </Field>
          <div className="mt-2 border-t border-border/70 pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground/90">Your own privacy policy and terms (optional)</h3>
          </div>
          <Field id="pol-priv" count={{ value: form.privacyPolicy, max: POLICY_TEXT_MAX * 4 }} label="Privacy policy" error={errors.privacyPolicy} hint="Shown at /policies/privacy. Empty: the page shows the platform default, clearly labelled.">
            <Textarea id="pol-priv" rows={5} maxLength={POLICY_TEXT_MAX * 4} value={form.privacyPolicy} onChange={(e) => set("privacyPolicy", e.target.value)} aria-invalid={!!errors.privacyPolicy} aria-describedby={errors.privacyPolicy ? "pol-priv-error" : undefined} className={FOCUS_RING} />
          </Field>
          <Field id="pol-terms" count={{ value: form.termsPolicy, max: POLICY_TEXT_MAX * 4 }} label="Terms of sale" error={errors.termsPolicy} hint="Shown at /policies/terms. Empty: the page shows the platform default, clearly labelled.">
            <Textarea id="pol-terms" rows={5} maxLength={POLICY_TEXT_MAX * 4} value={form.termsPolicy} onChange={(e) => set("termsPolicy", e.target.value)} aria-invalid={!!errors.termsPolicy} aria-describedby={errors.termsPolicy ? "pol-terms-error" : undefined} className={FOCUS_RING} />
          </Field>
          {stale && <StaleEditBanner message="Someone else changed these settings since you opened this page. Reload to see their version, or save yours to replace it." onReload={() => window.location.reload()} onOverwrite={() => void save(true)} busy={saving} />}
          <FormFooter dirty={dirty} saving={saving} saveLabel="Save settings" error={server.formError} className="-mx-1" />
        </form>
      )}
    </FormSectionCard>
  );
}

function Field({ id, label, error, hint, count, children }: { id: string; label: string; error?: string; hint?: string; count?: { value: string; max: number }; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {count && <CharCount value={count.value} max={count.max} />}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}
