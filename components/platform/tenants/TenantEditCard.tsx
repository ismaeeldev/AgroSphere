"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { toast } from "@/lib/toast";
import { getPlanSummary } from "@/lib/plans";
import { stepUpFetch } from "@/components/platform/step-up";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface TenantEditCardProps {
  tenantId: string;
  name: string;
  subdomain: string;
  businessCategory: string;
  businessRegistrationNumber: string | null;
  plan: string;
  customPriceOverride: number | null;
  customPriceOverrideReason: string | null;
  host: string; // full storefront host, e.g. demo.localhost:3000 (from ROOT_DOMAIN, resolved on the server)
  canEdit: boolean; // platform_owner only — platform_staff can view, never see the Edit toggle
}

export function TenantEditCard({
  tenantId,
  name,
  subdomain,
  host,
  businessCategory,
  businessRegistrationNumber,
  plan,
  customPriceOverride,
  customPriceOverrideReason,
  canEdit,
}: TenantEditCardProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formName, setFormName] = useState(name);
  const [formCategory, setFormCategory] = useState(businessCategory);
  const [formRegNumber, setFormRegNumber] = useState(businessRegistrationNumber ?? "");
  const [formPlan, setFormPlan] = useState(plan);
  const [formCustomPrice, setFormCustomPrice] = useState(
    customPriceOverride !== null ? String(customPriceOverride) : ""
  );
  const [formReason, setFormReason] = useState("");
  // D-18: a downgrade that leaves staff seats/storage over the new plan cap is refused (409) until the operator acknowledges it.
  const [overQuota, setOverQuota] = useState<string | null>(null);
  const [ackOverQuota, setAckOverQuota] = useState(false);
  const [applyNowNotice, setApplyNowNotice] = useState<string | null>(null);
  const [applyNow, setApplyNow] = useState(false);

  const planChanged = formPlan !== plan;
  const storedPriceStr = customPriceOverride !== null ? String(customPriceOverride) : "";
  const priceTrimmed = formCustomPrice.trim();
  const priceChanged = priceTrimmed !== storedPriceStr;
  const showOverrideField = planChanged || customPriceOverride !== null;
  // Reason is needed when a price is being set (plan change or edit) or an existing override is cleared.
  const reasonRequired = (planChanged ? priceTrimmed !== "" : priceChanged) || (planChanged && applyNowNotice !== null); // F-609: apply-now downgrades need a reason too

  let priceError: string | null = null;
  let priceHint: string | null = null;
  if (showOverrideField && priceTrimmed !== "") {
    const n = Number(priceTrimmed);
    if (!Number.isFinite(n) || n <= 0) priceError = "Enter a valid amount greater than 0.";
    else if (n > 100000) priceError = "Price can't exceed $100,000.";
    else if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) priceError = "Use at most 2 decimal places.";
    else {
      const list = getPlanSummary().find((p) => p.tier === formPlan)?.price;
      if (list && (n > list * 3 || n < list * 0.25)) {
        priceHint = "This differs a lot from the plan's list price — double check.";
      }
    }
  }

  function resetForm() {
    setFormName(name);
    setFormCategory(businessCategory);
    setFormRegNumber(businessRegistrationNumber ?? "");
    setFormPlan(plan);
    setFormCustomPrice(storedPriceStr);
    setFormReason("");
    setError(null);
    setOverQuota(null);
    setAckOverQuota(false);
    setEditing(false);
  }

  async function handleSave() {
    if (priceError) {
      setError(priceError);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        name: formName,
        businessCategory: formCategory,
        businessRegistrationNumber: formRegNumber || null,
        plan: formPlan,
      };
      if (ackOverQuota) body.acknowledgeOverQuota = true;
      if (applyNow) { body.applyNow = true; if (!body.reason) body.reason = formReason; }
      if (planChanged) {
        // Plan change: only a freshly typed price counts as a custom price; otherwise the server
        // re-locks at the new plan's list price.
        if (priceTrimmed !== "") {
          body.customPriceOverride = Number(priceTrimmed);
          body.reason = formReason;
        }
      } else if (priceChanged) {
        body.customPriceOverride = priceTrimmed !== "" ? Number(priceTrimmed) : null;
        body.reason = formReason;
      }

      const res = await stepUpFetch(`/api/super-admin/tenants/${tenantId}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.error === "downgrade_over_quota") {
          setOverQuota(String(data.message ?? "This tenant exceeds the new plan limits.").replace(/ Re-submit with acknowledgeOverQuota to confirm.$/, ""));
          setAckOverQuota(false);
          return;
        }
        if (data?.error === "downgrade_apply_now_required") {
          setApplyNowNotice(String(data.message));
          setApplyNow(false);
          return;
        }
        const m = data?.message ?? "Something went wrong.";
        setError(m);
        toast.error(m);
        return;
      }
      setEditing(false);
      toast.success("Tenant updated");
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="rounded-xl border shadow-2xs">
      <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
        <div>
          <CardTitle className="text-base font-bold text-foreground font-[family-name:var(--font-heading)]">
            Tenant Specification & Plan
          </CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Account registration identifiers and pricing configurations.
          </p>
        </div>
        {canEdit && !editing && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)} className="min-h-11 rounded-md border-input text-xs font-semibold">
            Edit Details
          </Button>
        )}
        {!canEdit && (
          <div className="flex flex-col items-end gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled
              title="Only platform owners can edit tenants"
              aria-describedby="tenant-edit-owner-only"
              className="min-h-11 rounded-md border-input text-xs font-semibold"
            >
              Edit Details
            </Button>
            <p id="tenant-edit-owner-only" className="text-xs text-muted-foreground">
              Only platform owners can edit tenants
            </p>
          </div>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-5 pt-6">
        {!editing ? (
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
            <Field label="Store Legal Name" value={<span className="font-semibold text-foreground">{name}</span>} />
            <Field
              label="Subdomain"
              value={
                <span className="font-mono text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
                  {host}
                </span>
              }
            />
            <Field label="Business Category" value={<span className="capitalize">{businessCategory}</span>} />
            <Field
              label="Registration Number"
              value={
                businessRegistrationNumber ? (
                  <span className="font-mono text-xs">{businessRegistrationNumber}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )
              }
            />
            <Field
              label="Subscription Tier"
              value={<span className="capitalize font-bold text-primary-ink">{plan}</span>}
            />
            {customPriceOverride !== null && (
              <div className="sm:col-span-2 flex min-w-0 flex-col gap-1 rounded-lg border border-primary/30 bg-primary/5 p-3.5 break-words [overflow-wrap:anywhere]">
                <dt className="text-xs font-bold uppercase tracking-wider text-primary-ink">Custom Negotiated Price Override</dt>
                <dd className="min-w-0 text-sm font-semibold text-foreground break-words whitespace-pre-wrap [overflow-wrap:anywhere]">
                  Negotiated price: ${customPriceOverride.toFixed(2)}/mo (overrides {plan}&apos;s list price)
                  {customPriceOverrideReason && (
                    <span className="mt-0.5 block min-w-0 break-words whitespace-pre-wrap text-xs font-normal text-primary-ink [overflow-wrap:anywhere]">
                      Reason: &ldquo;{customPriceOverrideReason}&rdquo;
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        ) : (
          <div className="flex flex-col gap-4.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name" className="text-sm font-medium normal-case">
                Company / Store Name
              </Label>
              <Input
                id="name"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="h-11 rounded-md"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="subdomain" className="text-sm font-medium normal-case">
                Subdomain (Permanent)
              </Label>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <div
                      id="subdomain"
                      tabIndex={0}
                      role="textbox"
                      aria-readonly="true"
                      aria-describedby="subdomain-help"
                      className="flex items-center gap-2 rounded-md border-input bg-muted px-3 py-2 text-sm text-muted-foreground cursor-not-allowed outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <Lock className="size-3.5" aria-hidden />
                      <span className="font-mono">{subdomain}</span>
                    </div>
                  }
                />
                <TooltipContent>Subdomain is permanent and can never be changed once set.</TooltipContent>
              </Tooltip>
              <p id="subdomain-help" className="text-xs text-muted-foreground">
                Subdomain can&apos;t be changed
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="category" className="text-sm font-medium normal-case">Business category</Label>
              <Input id="category" value={formCategory} onChange={(e) => setFormCategory(e.target.value)} />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="regNumber" className="text-sm font-medium normal-case">Business registration number</Label>
              <Input id="regNumber" value={formRegNumber} onChange={(e) => setFormRegNumber(e.target.value)} />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="plan" className="text-sm font-medium normal-case">Plan</Label>
              <Select value={formPlan} onValueChange={(v) => {
                  if (!v) return;
                  setFormPlan(v);
                  // New plan: drop the pre-filled override so a list-price change isn't sent as custom.
                  setFormCustomPrice(v === plan ? storedPriceStr : "");
                  setFormReason("");
                  setOverQuota(null);
                  setAckOverQuota(false);
                }}>
                <SelectTrigger id="plan" className="w-full">
                  <SelectValue>{(v: string | null) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : "Plan")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="startup">Startup</SelectItem>
                  <SelectItem value="standard">Standard</SelectItem>
                  <SelectItem value="business">Business</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* customPriceOverride only revealed when a plan change is actually in progress —
                per the UI Reference's "sales-negotiated custom deal" framing, this is a rare
                override tool, not a default part of every edit. */}
            {showOverrideField && (
              <div className="flex flex-col gap-3 rounded-lg border border-dashed p-4">
                {customPriceOverride !== null && (
                  <p className="text-xs text-muted-foreground">
                    Current negotiated price: ${customPriceOverride.toFixed(2)}/mo
                    {planChanged ? " (cleared when the plan changes unless you enter a new one)" : ""}
                  </p>
                )}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="customPrice" className="text-sm font-medium normal-case">Negotiated price override (optional)</Label>
                  <Input
                    id="customPrice"
                    type="number"
                    step="0.01"
                    placeholder="Leave blank to use the new plan's list price"
                    value={formCustomPrice}
                    aria-invalid={priceError ? true : undefined}
                    aria-describedby={priceError ? "customPrice-error" : priceHint ? "customPrice-hint" : undefined}
                    onChange={(e) => setFormCustomPrice(e.target.value)}
                  />
                  {priceError && (
                    <p id="customPrice-error" role="alert" className="text-xs text-destructive">{priceError}</p>
                  )}
                  {!priceError && priceHint && (
                    <p id="customPrice-hint" className="text-xs text-foreground">{priceHint}</p>
                  )}
                </div>
                {reasonRequired && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="reason" className="text-sm font-medium normal-case">Reason (required, 10-500 characters)</Label>
                    <Textarea
                      id="reason"
                      value={formReason}
                      onChange={(e) => setFormReason(e.target.value)}
                      minLength={10}
                      maxLength={500}
                    />
                  </div>
                )}
              </div>
            )}

            {overQuota && (
              <div role="alert" className="flex flex-col gap-2 rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm">
                <p>{overQuota}</p>
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={ackOverQuota} onChange={(e) => setAckOverQuota(e.target.checked)} className="size-5" />
                  I understand and want to downgrade anyway
                </label>
              </div>
            )}
            {applyNowNotice && (
              <div role="alert" className="flex flex-col gap-2 rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm">
                <p>{applyNowNotice}</p>
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} className="size-5" />
                  Apply now (needs a reason of at least 10 characters in the reason box)
                </label>
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

            <div className="mt-2 flex items-center gap-3">
              <Button onClick={handleSave} disabled={submitting || !!priceError || (reasonRequired && formReason.trim().length < 10) || (overQuota !== null && !ackOverQuota)} className="rounded-md bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">
                {submitting ? "Saving changes…" : "Save Changes"}
              </Button>
              <Button variant="ghost" onClick={resetForm} disabled={submitting} className="rounded-md">
                Cancel
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words">{value}</dd>
    </div>
  );
}
