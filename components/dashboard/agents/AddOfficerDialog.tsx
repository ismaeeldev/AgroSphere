"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ImagePlus, Loader2, Search, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { CheckboxField } from "@/components/dashboard/ui/ChoiceFields";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  CONSENT_REQUIRED_MESSAGE,
  parseListingInput,
  parseNewOfficer,
  phoneDigitsForSearch,
  type AgentField,
  type NewOfficerInput,
  type OfficerSearchResultDTO,
} from "@/lib/agents/shared";
import { EMPTY_LISTING_VALUES, FOCUS_RING, ListingFields, type ListingFormValues } from "./ListingFields";
import { OfficerAvatar } from "./OfficerAvatar";

type Step = "search" | "create" | "listing-details";
type FieldError = { field: AgentField; message: string } | null;

const TITLES: Record<Step, string> = {
  search: "Find a Field Officer",
  create: "Create New Officer",
  "listing-details": "Listing Details",
};
const DESCRIPTIONS: Record<Step, string> = {
  search: "Search first — the person may already be on AgroSphere through another company.",
  create: "Only create a new identity if the search found nobody. These details are shared and read-only for other companies.",
  "listing-details": "How this officer appears on your storefront.",
};

interface NewOfficerForm {
  name: string;
  phone: string;
  whatsapp: string;
  experience: string;
  specializations: string[];
  image: string | null;
}
const EMPTY_NEW: NewOfficerForm = { name: "", phone: "", whatsapp: "", experience: "", specializations: [], image: null };

/**
 * One Dialog, three internal steps (plain conditional swaps — no stepper chrome). The dialog never
 * closes/reopens between steps. Nothing is written until the final "Add to my officers" submit:
 * a new Officer identity and this tenant's listing are created together server-side, so abandoning
 * mid-flow can never leave an orphan shared identity behind.
 */
export function AddOfficerDialog({
  open,
  onOpenChange,
  onSaved,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  /** D-011: the opener button. The search input autofocuses on mount, so the primitive loses the opener and Esc dropped focus on <body>. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const [step, setStep] = useState<Step>("search");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<OfficerSearchResultDTO[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [autoExpanded, setAutoExpanded] = useState(false);
  const [selected, setSelected] = useState<OfficerSearchResultDTO | null>(null);
  const [newOfficer, setNewOfficer] = useState<NewOfficerForm>(EMPTY_NEW);
  const [specInput, setSpecInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [listing, setListing] = useState<ListingFormValues>(EMPTY_LISTING_VALUES);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<FieldError>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const searchSeq = useRef(0);
  // Query the user deliberately backed out of auto-expanded "create" for: don't bounce them again.
  const skipAutoExpandFor = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { formRef, requestFocus } = useFocusFirstInvalid();

  // Reset everything each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      setStep("search");
      setQuery("");
      setResults(null);
      setSearching(false);
      setSearchError(null);
      setAutoExpanded(false);
      setSelected(null);
      setNewOfficer(EMPTY_NEW);
      setSpecInput("");
      setListing(EMPTY_LISTING_VALUES);
      setConsent(false);
      setError(null);
      setSubmitError(null);
      setSubmitting(false);
      submittingRef.current = false;
    }, 0);
    return () => clearTimeout(t);
  }, [open]);

  // Debounced platform-wide search.
  useEffect(() => {
    if (!open || step !== "search") return;
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (q.length < 2) {
      const t = setTimeout(() => {
        setResults(null);
        setSearching(false);
        setSearchError(null);
        setAutoExpanded(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(`/api/dashboard/agents/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, cache: "no-store" });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (seq !== searchSeq.current) return;
        const found = (body.results ?? []) as OfficerSearchResultDTO[];
        setResults(found);
        // Zero matches for a real query: the search already confirmed nobody exists, so go
        // straight to "create" (prefilled) without a second click. Needs 3+ chars so a half-typed
        // name doesn't yank the user out of the search box.
        if (found.length === 0 && q.length >= 3 && skipAutoExpandFor.current !== q) {
          const phoneish = phoneDigitsForSearch(q) !== "";
          setNewOfficer((cur) => ({
            ...cur,
            name: cur.name || (phoneish ? "" : q),
            phone: cur.phone || (phoneish ? q : ""),
          }));
          setAutoExpanded(true);
          setStep("create");
        }
      } catch (err) {
        if (ctrl.signal.aborted || seq !== searchSeq.current) return;
        setResults(null);
        setSearchError(apiErrorMessage(err, "Search failed — check your connection and try again."));
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [open, step, query]);

  const clearError = useCallback((f: AgentField) => setError((c) => (c?.field === f ? null : c)), []);

  function pick(r: OfficerSearchResultDTO) {
    setSelected(r);
    setSubmitError(null);
    setError(null);
    setStep("listing-details");
  }

  function startCreate() {
    const q = query.trim();
    const phoneish = phoneDigitsForSearch(q) !== "";
    if (q) setNewOfficer((cur) => ({ ...cur, name: cur.name || (phoneish ? "" : q), phone: cur.phone || (phoneish ? q : "") }));
    setAutoExpanded(false);
    setStep("create");
  }

  function addSpec(raw: string) {
    const t = raw.trim().replace(/,$/, "").trim();
    if (!t) return;
    setNewOfficer((cur) =>
      cur.specializations.some((s) => s.toLowerCase() === t.toLowerCase()) || cur.specializations.length >= 8
        ? cur
        : { ...cur, specializations: [...cur.specializations, t] }
    );
    setSpecInput("");
    clearError("specializations");
  }

  async function uploadPhoto(file: File) {
    setUploading(true);
    clearError("image");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/dashboard/agents/upload-image", { method: "POST", body: fd });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      setNewOfficer((cur) => ({ ...cur, image: body.url as string }));
    } catch (err) {
      const message = apiErrorMessage(err, "Photo upload failed — try again, or continue without a photo.");
      setError({ field: "image", message });
      toast.error(message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    // Flush a half-typed specialization chip.
    const pending = specInput.trim();
    const specs = pending && !newOfficer.specializations.some((s) => s.toLowerCase() === pending.toLowerCase()) ? [...newOfficer.specializations, pending] : newOfficer.specializations;
    const parsed = parseNewOfficer({ ...newOfficer, specializations: specs });
    if (!parsed.ok) {
      setError({ field: parsed.field, message: parsed.message });
      requestFocus();
      return;
    }
    setNewOfficer({ ...newOfficer, specializations: specs });
    setSpecInput("");
    setError(null);
    setSelected(null);
    setStep("listing-details");
  }

  async function submitListing(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);
    const parsed = parseListingInput(listing);
    if (!parsed.ok) {
      setError({ field: parsed.field, message: parsed.message });
      requestFocus();
      return;
    }
    if (!consent) {
      setError({ field: "consent", message: CONSENT_REQUIRED_MESSAGE });
      requestFocus();
      return;
    }
    let newIdentity: NewOfficerInput | null = null;
    if (!selected) {
      const p = parseNewOfficer(newOfficer);
      if (!p.ok) {
        setError({ field: p.field, message: p.message });
        setStep("create");
        return;
      }
      newIdentity = p.data;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch("/api/dashboard/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...parsed.data,
          consent: true,
          ...(selected ? { officerId: selected.id } : { newOfficer: newIdentity }),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiErr = parseApiError(body);
        if (apiErr.error === "validation_error" && typeof apiErr.field === "string") {
          const f = apiErr.field as AgentField;
          setError({ field: f, message: apiErr.message });
          if (["name", "phone", "whatsapp", "experience", "specializations", "image"].includes(f)) setStep("create");
        } else if (apiErr.error === "consent_required") {
          setError({ field: "consent", message: apiErr.message });
        } else {
          const message = apiErrorMessage(apiErr, "Couldn't add this officer.");
          setSubmitError(message);
          toast.error(message);
        }
        return;
      }
      toast.success(`${body.agent?.name ?? "Officer"} added to your field officers.`);
      onSaved();
      onOpenChange(false);
    } catch (err) {
      const message = apiErrorMessage(err, "Couldn't add this officer — check your connection and try again.");
      setSubmitError(message);
      toast.error(message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const q = query.trim();
  const showResultsArea = q.length >= 2;
  const summaryName = selected?.name ?? newOfficer.name;
  const summaryImage = selected?.image ?? newOfficer.image;
  const err = (f: AgentField) => (error?.field === f ? error.message : null);

  return (
    // Closing mid-request would let the reset-on-open effect clear the in-flight guard (double POST on reopen).
    <Dialog open={open} onOpenChange={(o) => { if (!o && submittingRef.current) return; onOpenChange(o); }}>
      <DialogContent className="max-w-lg" finalFocus={returnFocusRef}>
        <DialogHeader>
          <span className="w-fit rounded-full border border-border/70 bg-muted/50 px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {step === "search" ? "Step 1 of 3 · Search Directory" : step === "create" ? "Step 2 of 3 · Officer Identity" : "Step 3 of 3 · Storefront Listing"}
          </span>
          <DialogTitle>{TITLES[step]}</DialogTitle>
          <DialogDescription>{DESCRIPTIONS[step]}</DialogDescription>
        </DialogHeader>

        {/* ---------------------------------------------------------------- search */}
        {step === "search" && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="officer-search">Search by name or phone number</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="officer-search"
                  type="search"
                  autoFocus
                  autoComplete="off"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Kamran Iqbal or 0300 9998887"
                  aria-describedby="officer-search-status"
                  className={cn("rounded-xl border-border/80 bg-muted/15 pl-9 shadow-2xs transition-colors duration-150 focus:bg-background motion-reduce:transition-none", FOCUS_RING)}
                />
              </div>
            </div>

            <div id="officer-search-status" aria-live="polite" className={cn(showResultsArea && "min-h-48")}>
              {!showResultsArea && <p className="text-sm text-muted-foreground">Type at least 2 characters. We search every officer on AgroSphere, not just yours.</p>}
              {showResultsArea && searching && (
                <ul className="flex flex-col gap-2.5" aria-label="Searching">
                  {[0, 1, 2].map((i) => (
                    <li key={i} className="flex h-16 items-center gap-3.5 rounded-xl border border-border/80 bg-card p-3 shadow-2xs">
                      <Skeleton className="h-10 w-10 rounded-full" />
                      <div className="flex flex-1 flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-1/2" />
                        <Skeleton className="h-3 w-3/4" />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {showResultsArea && !searching && searchError && (
                <p role="alert" className="text-sm text-destructive">
                  {searchError}
                </p>
              )}
              {showResultsArea && !searching && !searchError && results && results.length > 0 && (
                <ul className="flex flex-col gap-2.5">
                  {results.map((r) => (
                    <li key={r.id} className="flex items-center gap-3.5 rounded-xl border border-border/80 bg-card p-3 shadow-2xs transition-all duration-150 hover:border-border hover:bg-muted/20 hover:shadow-xs motion-reduce:transition-none">
                      <OfficerAvatar name={r.name} image={r.image} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">{r.name}</p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {r.specializations.slice(0, 3).map((s) => (
                            <Badge key={s} variant="secondary" className="rounded-md border border-border/60 bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground">
                              {s}
                            </Badge>
                          ))}
                          {r.specializations.length === 0 && <span className="text-xs text-muted-foreground">No specializations listed</span>}
                        </div>
                      </div>
                      {r.alreadyListed ? (
                        <span className="shrink-0 rounded-full border border-border/70 bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Already listed</span>
                      ) : (
                        <Button type="button" size="sm" variant="outline" onClick={() => pick(r)} className={cn("shrink-0 rounded-lg border-border/80 text-xs font-semibold shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)} aria-label={`List ${r.name}`}>
                          List this Officer
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {showResultsArea && !searching && !searchError && results && results.length === 0 && (
                <p role="status" className="rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground">
                  No matching officer found — create a new one below.
                </p>
              )}
              {showResultsArea && !searching && !searchError && results && (
                <p className="mt-3 text-sm text-muted-foreground">
                  Can&apos;t find them?{" "}
                  <button type="button" onClick={startCreate} className={cn("rounded-sm font-semibold text-primary-ink underline underline-offset-4", FOCUS_RING)}>
                    Create new
                  </button>
                </p>
              )}
            </div>
          </div>
        )}

        {/* ---------------------------------------------------------------- create */}
        {step === "create" && (
          <form ref={formRef} onSubmit={submitCreate} className="flex flex-col gap-4" noValidate>
            <button
              type="button"
              onClick={() => {
                setError(null);
                skipAutoExpandFor.current = query.trim();
                setStep("search");
              }}
              className={cn("inline-flex w-fit items-center gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground motion-reduce:transition-none", FOCUS_RING)}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to search
            </button>
            {autoExpanded && (
              <p role="status" className="rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-sm text-muted-foreground">
                No matching officer found — create a new one below.
              </p>
            )}

            <div className="flex items-center gap-4 rounded-xl border border-border/80 bg-muted/20 p-3.5 shadow-2xs">
              {newOfficer.image ? (
                <OfficerAvatar name={newOfficer.name || "?"} image={newOfficer.image} className="h-14 w-14" />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-dashed border-border/80 bg-background text-muted-foreground shadow-2xs" aria-hidden="true">
                  <ImagePlus className="h-5 w-5" />
                </span>
              )}
              <div className="flex flex-col items-start gap-1">
                <input
                  ref={fileRef}
                  id="officer-photo"
                  aria-label="Upload officer photo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadPhoto(f);
                  }}
                />
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()} className={cn("rounded-lg border-border/80 bg-background text-xs font-medium shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
                    {uploading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Uploading…
                      </>
                    ) : newOfficer.image ? (
                      "Replace photo"
                    ) : (
                      "Upload photo"
                    )}
                  </Button>
                  {newOfficer.image && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setNewOfficer((c) => ({ ...c, image: null }))} className={cn("rounded-lg text-xs", FOCUS_RING)}>
                      Remove
                    </Button>
                  )}
                </div>
                {err("image") ? <p role="alert" className="text-sm text-destructive">{err("image")}</p> : <p className="text-xs text-muted-foreground">Optional. PNG, JPEG or WEBP, up to 5 MB.</p>}
              </div>
            </div>

            <Field label="Full name" required error={err("name")}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={newOfficer.name}
                  maxLength={120}
                  onChange={(e) => {
                    setNewOfficer({ ...newOfficer, name: e.target.value });
                    clearError("name");
                  }}
                  className={FOCUS_RING}
                />
              )}
            </Field>

            <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
              <Field label="Phone" required error={err("phone")}>
                {(p) => (
                  <Input
                    {...p}
                    type="tel"
                    value={newOfficer.phone}
                    onChange={(e) => {
                      setNewOfficer({ ...newOfficer, phone: e.target.value });
                      clearError("phone");
                    }}
                    className={FOCUS_RING}
                  />
                )}
              </Field>
              <Field label="WhatsApp" optional error={err("whatsapp")}>
                {(p) => (
                  <Input
                    {...p}
                    type="tel"
                    value={newOfficer.whatsapp}
                    onChange={(e) => {
                      setNewOfficer({ ...newOfficer, whatsapp: e.target.value });
                      clearError("whatsapp");
                    }}
                    className={FOCUS_RING}
                  />
                )}
              </Field>
            </div>

            <Field label="Experience" error={err("experience")}>
              {(p) => (
                <Input
                  {...p}
                  value={newOfficer.experience}
                  maxLength={60}
                  placeholder="e.g. 15 years"
                  onChange={(e) => {
                    setNewOfficer({ ...newOfficer, experience: e.target.value });
                    clearError("experience");
                  }}
                  className={FOCUS_RING}
                />
              )}
            </Field>

            <Field label="Specializations" hint="Type one and press Enter or comma, e.g. Soil Health." error={err("specializations")}>
              {(p) => (
                <>
                  <Input
                    {...p}
                    value={specInput}
                    maxLength={40}
                    placeholder="Soil Health"
                    onChange={(e) => {
                      if (e.target.value.endsWith(",")) addSpec(e.target.value);
                      else setSpecInput(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSpec(specInput);
                      }
                    }}
                    onBlur={() => addSpec(specInput)}
                    className={FOCUS_RING}
                  />
                  {newOfficer.specializations.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Specializations added">
                      {newOfficer.specializations.map((s) => (
                        <li key={s} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border/70 bg-muted/60 py-0.5 pl-2.5 pr-1 text-xs font-medium text-foreground shadow-2xs">
                          <span className="min-w-0 truncate">{s}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${s}`}
                            onClick={() => setNewOfficer((c) => ({ ...c, specializations: c.specializations.filter((x) => x !== s) }))}
                            className={cn("relative flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-150 before:absolute before:-inset-2.5 hover:text-foreground motion-reduce:transition-none", FOCUS_RING)}
                          >
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Field>

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="ghost" className={cn("rounded-xl", FOCUS_RING)} />}>Cancel</DialogClose>
              <Button type="submit" disabled={uploading} className={cn("rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
                Continue
              </Button>
            </DialogFooter>
          </form>
        )}

        {/* ---------------------------------------------------------------- listing-details */}
        {step === "listing-details" && (
          <form ref={formRef} onSubmit={submitListing} className="flex flex-col gap-4" noValidate>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSubmitError(null);
                setStep(selected ? "search" : "create");
              }}
              className={cn("inline-flex w-fit items-center gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/60 hover:text-foreground motion-reduce:transition-none", FOCUS_RING)}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {selected ? "Back to search" : "Back to officer details"}
            </button>
            <div className="flex items-center gap-3.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 shadow-2xs">
              <OfficerAvatar name={summaryName} image={summaryImage} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{summaryName}</p>
                <p className="text-xs text-muted-foreground">{selected ? "Existing officer on AgroSphere" : "New officer"}</p>
              </div>
            </div>

            <ListingFields values={listing} onChange={setListing} error={error} onClearError={clearError} idPrefix="add-listing" autoFocusRole />

            <CheckboxField
              label="I confirm this officer has agreed to be listed on our storefront."
              checked={consent}
              onCheckedChange={(v) => {
                setConsent(v);
                clearError("consent");
              }}
              error={err("consent")}
            />

            {submitError && (
              <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                {submitError}
              </p>
            )}

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="ghost" className={cn("rounded-xl", FOCUS_RING)} />}>Cancel</DialogClose>
              <Button type="submit" disabled={submitting} className={cn("rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Adding…
                  </>
                ) : (
                  "Add to my officers"
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
