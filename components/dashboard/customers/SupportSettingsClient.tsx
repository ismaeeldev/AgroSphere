"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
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
  const [errors, setErrors] = useState<Record<string, string>>({});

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
      } catch (err) {
        toast.error(apiErrorMessage(err, "Could not load your support settings."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { supportEmail: email, supportPhone: phone, supportHours: hours };
    const check = parseSupportInput(payload);
    if (!check.ok) {
      setErrors({ [check.field]: check.message });
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const res = await fetch("/api/dashboard/settings/support", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (body?.field) setErrors({ [body.field]: body.message });
        throw parseApiError(body);
      }
      toast.success("Support contact saved. Your storefront will show it shortly.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not save your support settings."));
    } finally {
      setSaving(false);
    }
  }

  const previewEmail = email.trim();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Support contact</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Customer support</CardTitle>
            <CardDescription>
              Shown in your storefront footer and in order-confirmation emails. You are responsible for answering these messages; this is separate from AgroSphere platform support.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <Skeleton className="h-56 w-full" />
            ) : (
              <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
                <Field id="support-email" label="Support email" error={errors.supportEmail}>
                  <Input
                    id="support-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="help@yourstore.com"
                    aria-invalid={!!errors.supportEmail}
                    aria-describedby={errors.supportEmail ? "support-email-error" : undefined}
                    maxLength={254}
                    className={FOCUS_RING}
                  />
                </Field>
                <Field id="support-phone" label="Phone (optional)" error={errors.supportPhone}>
                  <Input
                    id="support-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 010 0100"
                    aria-invalid={!!errors.supportPhone}
                    aria-describedby={errors.supportPhone ? "support-phone-error" : undefined}
                    maxLength={SUPPORT_PHONE_MAX}
                    className={FOCUS_RING}
                  />
                </Field>
                <Field id="support-hours" label="Hours of operation (optional)" error={errors.supportHours}>
                  <Input
                    id="support-hours"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    placeholder="Mon-Fri, 9am-5pm"
                    aria-invalid={!!errors.supportHours}
                    aria-describedby={errors.supportHours ? "support-hours-error" : undefined}
                    maxLength={SUPPORT_HOURS_MAX}
                    className={FOCUS_RING}
                  />
                </Field>
                <Button type="submit" disabled={saving} className={cn("w-fit", FOCUS_RING)}>
                  {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : "Save contact"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Storefront footer preview</CardTitle>
            <CardDescription>This is how your contact appears under Support in the footer.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg bg-primary-glass p-5 text-white/80" data-testid="support-preview">
              <h4 className="mb-3 font-semibold text-white">Support</h4>
              <ul className="space-y-2 text-sm">
                <li>Contact Us</li>
                <li>AI Assistant</li>
                <li>My Account</li>
              </ul>
              {previewEmail ? (
                <address className="mt-4 space-y-1 text-sm not-italic text-white/70">
                  <p className="break-all">{previewEmail}</p>
                  {phone.trim() && <p>{phone.trim()}</p>}
                  {hours.trim() && <p className="text-white/70">{hours.trim()}</p>}
                </address>
              ) : (
                <p className="mt-4 text-sm text-white/70">Add a support email to show contact details here.</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
