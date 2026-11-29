"use client";

import { useRef, useState } from "react";
import { Loader2, MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { TOAST_DURATION } from "@/lib/toasts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ModalIcon } from "@/components/storefront/ui/ModalHero";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { mapApiErrorToFields } from "@/lib/form-errors";
import { EMPTY_SHIPPING_ADDRESS, type ShippingAddress } from "@/lib/checkout/shared";
import { LABEL_MAX, MAX_ADDRESSES, type SavedAddress } from "@/lib/addresses/shared";

// SF2 (requirement added by decision): the address book on /profile. List, add, edit, delete, set default. The checkout reads the same list.

const FIELDS: { name: keyof ShippingAddress; label: string; autoComplete: string; optional?: boolean; type?: string; inputMode?: "tel"; span?: boolean }[] = [
  { name: "fullName", label: "Full name", autoComplete: "name", span: true },
  { name: "phone", label: "Phone number", autoComplete: "tel", type: "tel", inputMode: "tel", span: true },
  { name: "line1", label: "Street address or farm name", autoComplete: "address-line1", span: true },
  { name: "line2", label: "Address line 2", autoComplete: "address-line2", optional: true, span: true },
  { name: "city", label: "Town / city", autoComplete: "address-level2" },
  { name: "region", label: "State / province", autoComplete: "address-level1", optional: true },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code", optional: true },
  { name: "country", label: "Country", autoComplete: "country-name" },
];

export function AddressBookSection({ initial }: { initial: SavedAddress[] }) {
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SavedAddress | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const busy = useRef(false);

  async function mutate<T>(id: string, fn: () => Promise<T>): Promise<T | null> {
    if (busy.current) return null;
    busy.current = true;
    setBusyId(id);
    try {
      return await fn();
    } catch {
      toast.error("We could not reach the store. Check your connection and try again.", { duration: TOAST_DURATION.error });
      return null;
    } finally {
      busy.current = false;
      setBusyId(null);
    }
  }
  const expired = (status: number) => {
    if (status !== 401) return false;
    toast.error("Your session has expired - please sign in again.", { duration: TOAST_DURATION.error });
    window.location.assign("/login?returnTo=/profile");
    return true;
  };

  async function makeDefault(a: SavedAddress) {
    await mutate(a.id, async () => {
      const res = await fetch(`/api/storefront/profile/addresses/${encodeURIComponent(a.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ setDefault: true }), signal: AbortSignal.timeout(30000) });
      if (expired(res.status)) return;
      if (res.ok) {
        setList((cur) => cur.map((x) => ({ ...x, isDefault: x.id === a.id })).sort((x, y) => Number(y.isDefault) - Number(x.isDefault)));
        toast.success("Default address updated.", { duration: TOAST_DURATION.success });
      } else toast.error("We could not update the default address.", { duration: TOAST_DURATION.error });
    });
  }

  async function remove(a: SavedAddress) {
    await mutate(a.id, async () => {
      const res = await fetch(`/api/storefront/profile/addresses/${encodeURIComponent(a.id)}`, { method: "DELETE", signal: AbortSignal.timeout(30000) });
      if (expired(res.status)) return;
      if (res.ok || res.status === 404) {
        setList((cur) => {
          const rest = cur.filter((x) => x.id !== a.id);
          return a.isDefault && rest.length > 0 ? rest.map((x, i) => (i === 0 ? { ...x, isDefault: true } : x)) : rest;
        });
        toast.success("Address removed.", { duration: TOAST_DURATION.success });
      } else toast.error("We could not remove that address.", { duration: TOAST_DURATION.error });
    });
    setConfirmDelete(null);
  }

  return (
    <section aria-labelledby="addresses-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="addresses-heading" className="text-xl font-semibold tracking-tight">
          Address book
        </h2>
        <Button type="button" variant="outline" size="sm" className="min-h-11 md:min-h-0" disabled={list.length >= MAX_ADDRESSES} onClick={() => setEditing("new")}>
          <Plus aria-hidden="true" /> Add address
        </Button>
      </div>
      {list.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-6 text-center">
          <MapPin className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
          <p className="mt-2 font-medium">No saved addresses yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Save your farm or delivery address once and pick it at checkout.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {list.map((a) => (
            <li key={a.id} className="flex flex-col justify-between gap-3 rounded-lg border bg-card p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{a.label || a.fullName}</p>
                  {a.isDefault && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary-ink">
                      <Star className="size-3" aria-hidden="true" /> Default
                    </span>
                  )}
                </div>
                <address className="mt-1.5 text-sm not-italic leading-relaxed text-muted-foreground">
                  {[a.fullName, a.line1, a.line2, [a.city, a.region, a.postalCode].filter(Boolean).join(", "), a.country, a.phone].filter(Boolean).map((l, i) => (
                    <span key={i} className="block break-words">
                      {l}
                    </span>
                  ))}
                </address>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button type="button" variant="ghost" size="sm" className="min-h-11 md:min-h-0" disabled={busyId === a.id} onClick={() => setEditing(a)} aria-label={`Edit address ${a.label || a.fullName}`}>
                  <Pencil aria-hidden="true" /> Edit
                </Button>
                {!a.isDefault && (
                  <Button type="button" variant="ghost" size="sm" className="min-h-11 md:min-h-0" disabled={busyId === a.id} onClick={() => makeDefault(a)} aria-label={`Make ${a.label || a.fullName} the default address`}>
                    {busyId === a.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Star aria-hidden="true" />} Make default
                  </Button>
                )}
                <Button type="button" variant="ghost" size="sm" className="min-h-11 text-destructive md:min-h-0" disabled={busyId === a.id} onClick={() => setConfirmDelete(a)} aria-label={`Delete address ${a.label || a.fullName}`}>
                  <Trash2 aria-hidden="true" /> Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <AddressDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={(saved, wasNew) => {
          setList((cur) => {
            const others = cur.filter((x) => x.id !== saved.id).map((x) => (saved.isDefault ? { ...x, isDefault: false } : x));
            return [...(wasNew ? [saved] : []), ...others, ...(wasNew ? [] : [saved])].sort((x, y) => Number(y.isDefault) - Number(x.isDefault));
          });
          setEditing(null);
          toast.success(wasNew ? "Address saved." : "Address updated.", { duration: TOAST_DURATION.success });
        }}
        onExpired={() => expired(401)}
        count={list.length}
      />

      <AlertDialog open={confirmDelete !== null} onOpenChange={(o) => !o && !busyId && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <ModalIcon tone="danger" icon={<Trash2 />} />
            <AlertDialogTitle className="text-xl font-bold tracking-tight">Delete this address?</AlertDialogTitle>
            <AlertDialogDescription>Past orders keep the address they were sent to. This only removes it from your address book.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 md:min-h-0" disabled={!!busyId}>Keep it</AlertDialogCancel>
            <Button type="button" variant="destructive" className="min-h-11 md:min-h-0" disabled={!!busyId} onClick={() => confirmDelete && remove(confirmDelete)}>
              {busyId && <Loader2 className="animate-spin" aria-hidden="true" />} Delete address
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function AddressDialog({ editing, onClose, onSaved, onExpired, count }: { editing: SavedAddress | "new" | null; onClose: () => void; onSaved: (a: SavedAddress, wasNew: boolean) => void; onExpired: () => boolean; count: number }) {
  const existing = editing && editing !== "new" ? editing : null;
  const [label, setLabel] = useState(existing?.label ?? "");
  const [addr, setAddr] = useState<ShippingAddress>(existing ? { fullName: existing.fullName, phone: existing.phone, line1: existing.line1, line2: existing.line2, city: existing.city, region: existing.region, postalCode: existing.postalCode, country: existing.country } : EMPTY_SHIPPING_ADDRESS);
  const [isDefault, setIsDefault] = useState(existing?.isDefault ?? count === 0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    // Instant feedback for empty required fields (no network round trip just to be told a field is blank); the server still validates everything.
    const missing: Record<string, string> = {};
    for (const fld of FIELDS) if (!fld.optional && !(addr[fld.name] ?? "").toString().trim()) missing[fld.name] = `${fld.label} is required.`;
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      setFormError(null);
      const first = FIELDS.find((x) => missing[x.name]);
      if (first) document.getElementById(`addr-${first.name}`)?.focus();
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const res = await fetch(existing ? `/api/storefront/profile/addresses/${encodeURIComponent(existing.id)}` : "/api/storefront/profile/addresses", {
        method: existing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({ ...addr, label, isDefault }),
      });
      if (res.status === 401 && onExpired()) return;
      const body = await res.json().catch(() => null);
      if (res.ok && body?.address) {
        onSaved(body.address as SavedAddress, !existing);
        return;
      }
      const mapped = mapApiErrorToFields(body);
      setErrors(mapped.fields);
      if (Object.keys(mapped.fields).length === 0) setFormError(mapped.error.message);
      else {
        const first = FIELDS.find((f) => mapped.fields[f.name]);
        if (first) window.setTimeout(() => document.getElementById(`addr-${first.name}`)?.focus(), 0);
      }
    } catch {
      setFormError("We could not reach the store. Check your connection and try again.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <Sheet open={editing !== null} onOpenChange={(o) => !o && !saving && onClose()}>
      {/* Right-hand side panel (long forms read better beside the page than in a centred pop-up): fixed header and footer, only the fields scroll. */}
      <SheetContent className="gap-0 p-0 sm:max-w-lg" overlayClassName="bg-black/40 backdrop-blur-[2px]">
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <SheetHeader className="border-b px-6 pb-4 pt-6 pr-14">
            <SheetTitle className="text-lg">{existing ? "Edit address" : "Add an address"}</SheetTitle>
            <SheetDescription>You can pick it at checkout. Nothing is shared with other stores.</SheetDescription>
          </SheetHeader>
          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-6 py-5">
          <div className="grid gap-1.5">
            <Label htmlFor="addr-label">Name this address (optional)</Label>
            <Input id="addr-label" value={label} maxLength={LABEL_MAX} placeholder="Home farm, Depot..." onChange={(e) => setLabel(e.target.value)} aria-invalid={!!errors.label} />
            {errors.label && <p role="alert" className="text-sm text-destructive">{errors.label}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map((f) => (
              <div key={f.name} className={f.span ? "grid gap-1.5 sm:col-span-2" : "grid gap-1.5"}>
                <Label htmlFor={`addr-${f.name}`}>
                  {f.label}
                  {f.optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
                </Label>
                <Input id={`addr-${f.name}`} type={f.type ?? "text"} inputMode={f.inputMode} autoComplete={`section-book ${f.autoComplete}`} value={addr[f.name] ?? ""} onChange={(e) => setAddr((a) => ({ ...a, [f.name]: e.target.value }))} aria-invalid={!!errors[f.name]} aria-describedby={errors[f.name] ? `addr-${f.name}-err` : undefined} />
                {errors[f.name] && <p id={`addr-${f.name}-err`} role="alert" className="text-sm text-destructive">{errors[f.name]}</p>}
              </div>
            ))}
          </div>
          <label htmlFor="addr-default" className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <input id="addr-default" type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} disabled={existing?.isDefault} className="size-5 accent-[color:var(--primary)]" />
            Use as my default address
          </label>
          {formError && <p role="alert" className="animate-in fade-in-0 text-sm text-destructive duration-200">{formError}</p>}
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-background px-6 py-4">
            <Button type="button" variant="outline" className="min-h-11 md:min-h-9" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" className="min-h-11 md:min-h-9" disabled={saving} aria-busy={saving}>
              {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              {saving ? "Saving..." : existing ? "Save changes" : "Save address"}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
