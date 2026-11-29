"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/shared/NativeSelect";
import { Section } from "@/components/dashboard/ui/GallerySection";
import { Field, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { Combobox, MultiSelect, type Option } from "@/components/dashboard/ui/Combobox";
import { CheckboxField, RadioGroup, SwitchField } from "@/components/dashboard/ui/ChoiceFields";
import { Stepper } from "@/components/dashboard/ui/Stepper";
import { CurrencyInput } from "@/components/dashboard/ui/CurrencyInput";
import { FileDrop, type FileEntry } from "@/components/dashboard/ui/FileDrop";
import { formatMinor, moneyFormat } from "@/components/dashboard/ui/form-logic";

const CROPS: Option[] = [
  { value: "wheat", label: "Wheat" }, { value: "maize", label: "Maize", hint: "Kharif" }, { value: "rice", label: "Rice (Basmati, long grain, aged for twelve months)" },
  { value: "cotton", label: "Cotton", disabled: true }, { value: "sugarcane", label: "Sugarcane" }, { value: "sorghum", label: "Sorghum" }, { value: "soy", label: "Soybean" },
];
const US = moneyFormat("en-US", 2);

/** The whole form kit in its states, plus one submit demo that focuses the first invalid field. */
export function GalleryForms() {
  const [crop, setCrop] = useState<string | null>("wheat");
  const [crops, setCrops] = useState<string[]>(["maize", "rice"]);
  const [qty, setQty] = useState(3);
  const [price, setPrice] = useState<number | null>(1999);
  const [priceOk, setPriceOk] = useState(true);
  const [plan, setPlan] = useState<string | null>("standard");
  const [files, setFiles] = useState<FileEntry[]>([
    { id: "f1", name: "soil-report-2026-field-north-quadrant-section-b-final-v3.pdf", size: 482_113, status: "done" },
    { id: "f2", name: "invoice.pdf", size: 90_000, status: "error", error: "Upload failed. Check your connection and retry." },
  ]);
  const timers = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  useEffect(() => { const t = timers.current; return () => t.forEach(clearInterval); }, []);

  const addFiles = (accepted: File[]) => {
    for (const f of accepted) {
      const id = `${f.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setFiles((cur) => [...cur, { id, name: f.name, size: f.size, status: "uploading", progress: 0 }]);
      const iv = setInterval(() => {
        setFiles((cur) => cur.map((x) => (x.id === id && x.status === "uploading" ? (x.progress ?? 0) >= 100 ? { ...x, status: "done" as const } : { ...x, progress: Math.min(100, (x.progress ?? 0) + 20) } : x)));
      }, 400);
      timers.current.set(id, iv);
    }
  };
  const removeFile = (id: string) => { clearInterval(timers.current.get(id)); timers.current.delete(id); setFiles((cur) => cur.filter((x) => x.id !== id)); };

  // Submit demo: validate, set errors, then request focus on the first aria-invalid control.
  const [demo, setDemo] = useState({ name: "", crop: null as string | null, amount: null as number | null, terms: false });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const { formRef, requestFocus } = useFocusFirstInvalid();
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!demo.name.trim()) next.name = "Enter a name for the batch.";
    if (!demo.crop) next.crop = "Choose a crop.";
    if (demo.amount === null || demo.amount <= 0) next.amount = "Enter an amount greater than zero.";
    if (!demo.terms) next.terms = "Accept the terms to continue.";
    setErrs(next);
    setSubmitted(Object.keys(next).length === 0);
    if (Object.keys(next).length) requestFocus();
  };

  return (
    <Section title="Form kit">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 md:grid-cols-2">
        <Field label="Text (default)" hint="Shown to customers on the product page.">{(p) => <Input {...p} placeholder="Placeholder" />}</Field>
        <Field label="Text (error)" error="Enter a name between 2 and 60 characters." required>{(p) => <Input {...p} defaultValue="x" />}</Field>
        <Field label="Text (disabled)">{(p) => <Input {...p} disabled defaultValue="Locked by an admin" />}</Field>
        <Field label="Text (checking)" pending="Checking availability…" hint="Letters and digits only.">{(p) => <Input {...p} defaultValue="north-farm" aria-busy="true" />}</Field>
        <Field label="Long label that keeps going to check wrapping behaviour on narrow screens and inside two columns" hint="A long hint that also wraps across several lines to verify that nothing overflows its column or pushes the layout sideways on a phone." optional>{(p) => <Input {...p} defaultValue="A very long value that does not fit in the field and must scroll inside the input instead of breaking the layout" />}</Field>
        <Field label="Textarea" hint="Up to 500 characters." className="md:col-span-1">{(p) => <Textarea {...p} rows={3} />}</Field>
        <Field label="Native select" hint="OS picker on phones.">{(p) => <NativeSelect {...p} defaultValue="b" wrapperClassName="w-full"><option value="a">Pending</option><option value="b">Processing</option><option value="c">Shipped</option></NativeSelect>}</Field>
        <Field label="Native select (error)" error="Choose a status.">{(p) => <NativeSelect {...p} defaultValue="" wrapperClassName="w-full"><option value="">Select…</option><option value="a">Pending</option></NativeSelect>}</Field>

        <Field label="Combobox" hint="Type to filter, arrows to move, Enter to pick.">{(p) => <Combobox {...p} options={CROPS} value={crop} onValueChange={setCrop} placeholder="Search crops" />}</Field>
        <Field label="Combobox (error)" error="Choose a crop." required>{(p) => <Combobox {...p} options={CROPS} value={null} onValueChange={() => {}} placeholder="Search crops" />}</Field>
        <Field label="Combobox (loading)">{(p) => <Combobox {...p} options={[]} value={null} onValueChange={() => {}} loading placeholder="Loading suppliers" />}</Field>
        <Field label="Combobox (disabled)">{(p) => <Combobox {...p} options={CROPS} value="maize" onValueChange={() => {}} disabled />}</Field>
        <Field label="Multi-select" hint="Backspace removes the last chip." className="md:col-span-2">{(p) => <MultiSelect {...p} options={CROPS} values={crops} onValuesChange={setCrops} placeholder="Add crops" listLabel="Crops" />}</Field>

        <Field label="Quantity" hint="Arrows step by 1, PageUp/PageDown by 10.">{(p) => <Stepper {...p} label="quantity" value={qty} onValueChange={setQty} min={0} max={50} />}</Field>
        <Field label="Quantity (disabled)">{(p) => <Stepper {...p} label="quantity" value={2} onValueChange={() => {}} min={0} max={50} disabled />}</Field>
        <Field label="Price" hint={`Stored as ${price ?? "no"} minor units (${price === null ? "empty" : formatMinor(price, US)}).`} error={priceOk ? undefined : "Enter a valid amount, up to 2 decimals."}>{(p) => <CurrencyInput {...p} value={price} onValueChange={(m, ok) => { setPrice(ok ? m : price); setPriceOk(ok); }} currency="USD" />}</Field>
        <Field label="Price (EUR, de-DE)" hint="Comma decimal, dot grouping.">{(p) => <CurrencyInput {...p} value={123456789} onValueChange={() => {}} currency="EUR" locale="de-DE" />}</Field>

        <RadioGroup legend="Plan" name="plan" value={plan} onValueChange={setPlan} required hint="You can change this later." options={[{ value: "basic", label: "Basic", hint: "Up to 100 products" }, { value: "standard", label: "Standard", hint: "Up to 5,000 products and priority support" }, { value: "pro", label: "Pro (disabled)", disabled: true }]} />
        <RadioGroup legend="Plan (error)" name="plan2" value={null} onValueChange={() => {}} error="Choose a plan." options={[{ value: "a", label: "Monthly" }, { value: "b", label: "Yearly" }]} orientation="horizontal" />
        <div className="space-y-1">
          <CheckboxField label="Send order notifications" hint="Email, once per order." defaultChecked />
          <CheckboxField label="Accept terms (error)" error="Accept the terms to continue." />
          <CheckboxField label="Disabled option" disabled />
        </div>
        <div className="space-y-1">
          <SwitchField label="Publish storefront" hint="Customers can see and buy products." defaultChecked />
          <SwitchField label="Maintenance mode" loading hint="Saving…" />
          <SwitchField label="Disabled switch" disabled />
        </div>

        <div className="md:col-span-2">
          <Field label="Attachments" hint="PDF or images, up to 2 MB each, 4 files.">
            {(p) => <FileDrop {...p} accept=".pdf,image/*" maxBytes={2 * 1024 * 1024} maxFiles={4} files={files} onAdd={addFiles} onRemove={removeFile} />}
          </Field>
        </div>
      </div>

      <form ref={formRef} noValidate onSubmit={onSubmit} className="space-y-4 rounded-lg border border-dashed p-4" aria-label="Validation demo">
        <h3 className="text-sm font-semibold">Submit and focus first invalid field</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field label="Batch name" required error={errs.name}>{(p) => <Input {...p} value={demo.name} onChange={(e) => setDemo({ ...demo, name: e.target.value })} />}</Field>
          <Field label="Crop" required error={errs.crop}>{(p) => <Combobox {...p} options={CROPS} value={demo.crop} onValueChange={(v) => setDemo({ ...demo, crop: v })} placeholder="Search crops" />}</Field>
          <Field label="Amount" required error={errs.amount}>{(p) => <CurrencyInput {...p} value={demo.amount} onValueChange={(m) => setDemo({ ...demo, amount: m })} />}</Field>
        </div>
        <CheckboxField label="I accept the terms" error={errs.terms} checked={demo.terms} onCheckedChange={(v) => setDemo({ ...demo, terms: v })} />
        <div className="flex items-center gap-3">
          <Button type="submit">Submit</Button>
          <p role="status" className="text-sm text-muted-foreground">{submitted ? "Saved." : Object.keys(errs).length ? `${Object.keys(errs).length} fields need attention.` : ""}</p>
        </div>
      </form>
    </Section>
  );
}
