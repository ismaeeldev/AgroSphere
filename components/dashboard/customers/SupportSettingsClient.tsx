"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { FieldError, FormFooter, FormSectionCard } from "@/components/dashboard/forms/FormCards";
import { useFormErrors } from "@/components/dashboard/forms/useFormErrors";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { parseSupportInput, SUPPORT_HOURS_MAX, SUPPORT_PHONE_MAX } from "@/lib/customers/shared";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

// Module 9.4 (SRS 3.9.1) - the TENANT's own support contact. Inline validation here reuses the
// SAME parser the PUT route runs (the route is the authoritative check).
export function SupportSettingsClient() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [hours, setHours] = useState("");
  const [clientErrors, setErrors] = useState<Record<string, string>>({});
  const server = useFormErrors();
  const errors: Record<string, string | undefined> = { ...server.fields, ...clientErrors };
  const [saved, setSaved] = useState({ email: "", phone: "", hours: "" });
  const dirty = email !== saved.email || phone !== saved.phone || hours !== saved.hours;

  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const savingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/dashboard/settings/support");
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (cancelled) return;
        setEmail(body.supportEmail ?? "");
        setPhone(body.supportPhone ?? "");
        setHours(body.supportHours ?? "");
        setSaved({ email: body.supportEmail ?? "", phone: body.supportPhone ?? "", hours: body.supportHours ?? "" });
        setLoadFailed(false);
      } catch (err) {
        // Never show the (blank) form after a failed load: saving it would wipe the stored contact.
        if (!cancelled) setLoadFailed(true);
        toast.error(apiErrorMessage(err, "Could not load your support settings."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    const payload = { supportEmail: email, supportPhone: phone, supportHours: hours };
    const check = parseSupportInput(payload);
    if (!check.ok) {
      setErrors({ [check.field]: check.message });
      return;
    }
    setErrors({});
    server.clear();
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/settings/support", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setSaved({ email, phone, hours });
      toast.success("Support contact saved. Your storefront will show it shortly.");
    } catch (err) {
      server.apply(err);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const previewEmail = email.trim();
  return (
    <div className="flex w-full flex-col gap-4">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <FormSectionCard
          id="support-contact"
          title="Customer support"
          description="Shown in your storefront footer and order-confirmation emails. Messages from your contact form arrive in Customer Messages."
        >
            {loading ? (
              <Skeleton className="h-56 w-full" />
            ) : loadFailed ? (
              <div role="alert" className="flex flex-col items-start gap-3 text-sm">
                <p className="text-destructive">Your support settings could not be loaded. Check your connection and try again.</p>
                <Button type="button" variant="outline" className={FOCUS_RING} onClick={() => { setLoading(true); setLoadFailed(false); setAttempt((n) => n + 1); }}>
                  Retry
                </Button>
              </div>
            ) : (
              <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
                <Field id="support-email" label="Support email" error={errors.supportEmail}>
                  <Input
                    id="support-email"
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); server.clearField("supportEmail"); }}
                    placeholder="help@yourstore.com"
                    aria-invalid={!!errors.supportEmail}
                    aria-describedby={errors.supportEmail ? "support-email-error" : undefined}
                    maxLength={254}
                    className={`font-mono text-sm ${FOCUS_RING}`}
                  />
                </Field>
                <Field id="support-phone" label="Phone (optional)" error={errors.supportPhone}>
                  <Input
                    id="support-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => { setPhone(e.target.value); server.clearField("supportPhone"); }}
                    placeholder="+1 555 010 0100"
                    aria-invalid={!!errors.supportPhone}
                    aria-describedby={errors.supportPhone ? "support-phone-error" : undefined}
                    maxLength={SUPPORT_PHONE_MAX}
                    className={`font-mono text-sm ${FOCUS_RING}`}
                  />
                </Field>
                <Field id="support-hours" label="Hours of operation (optional)" error={errors.supportHours}>
                  <Input
                    id="support-hours"
                    value={hours}
                    onChange={(e) => { setHours(e.target.value); server.clearField("supportHours"); }}
                    placeholder="Mon-Fri, 9am-5pm"
                    aria-invalid={!!errors.supportHours}
                    aria-describedby={errors.supportHours ? "support-hours-error" : undefined}
                    maxLength={SUPPORT_HOURS_MAX}
                    className={FOCUS_RING}
                  />
                </Field>
                <FormFooter dirty={dirty} saving={saving} saveLabel="Save contact" error={server.formError} className="-mx-1" />
              </form>
            )}
        </FormSectionCard>

        <FormSectionCard id="support-preview" title="Storefront footer preview" description="This is how your contact appears under Support in the footer." className="self-start lg:sticky lg:top-6">
            <div className="overflow-hidden rounded-xl border border-border/80 bg-card/70 p-5 shadow-2xs backdrop-blur-xs transition-colors duration-150 hover:bg-card/90 motion-reduce:transition-none" data-testid="support-preview">
              <div className="mb-3.5 flex items-center justify-between border-b border-border/70 pb-2.5">
                <p className="text-sm font-semibold tracking-tight text-foreground">Support</p>
                <span className="rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary-ink shadow-2xs">
                  Footer Column
                </span>
              </div>
              <ul className="space-y-2 text-sm font-medium text-muted-foreground">
                <li className="hover:text-foreground">Contact Us</li>
                <li className="hover:text-foreground">AI Assistant</li>
                <li className="hover:text-foreground">My Account</li>
              </ul>
              {previewEmail ? (
                <address className="mt-4 space-y-1 border-t border-border/70 pt-3 font-mono text-xs not-italic text-muted-foreground">
                  <p className="break-all font-semibold text-foreground">{previewEmail}</p>
                  {phone.trim() && <p>{phone.trim()}</p>}
                  {hours.trim() && <p className="font-sans text-muted-foreground/80">{hours.trim()}</p>}
                </address>
              ) : (
                <p className="mt-4 border-t border-border/70 pt-3 text-xs text-muted-foreground">Add a support email to show contact details here.</p>
              )}
            </div>
        </FormSectionCard>
      </div>
    </div>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}
