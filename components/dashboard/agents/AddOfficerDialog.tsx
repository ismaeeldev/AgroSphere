"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ImagePlus, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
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
      setError({ field: "image", message: apiErrorMessage(err, "Photo upload failed — try again, or continue without a photo.") });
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
      return;
    }
    if (!consent) {
      setError({ field: "consent", message: CONSENT_REQUIRED_MESSAGE });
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
          setSubmitError(apiErrorMessage(apiErr, "Couldn't add this officer."));
        }
        return;
      }
      toast.success(`${body.agent?.name ?? "Officer"} added to your field officers.`);
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setSubmitError(apiErrorMessage(err, "Couldn't add this officer — check your connection and try again."));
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
  const fieldCls = (f: AgentField) => cn(FOCUS_RING, err(f) && "border-destructive");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{TITLES[step]}</DialogTitle>
          <DialogDescription>{DESCRIPTIONS[step]}</DialogDescription>
        </DialogHeader>

        {/* ---------------------------------------------------------------- search */}
        {step === "search" && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="officer-search">Search by name or phone number</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="officer-search"
                  type="search"
                  autoFocus
                  autoComplete="off"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Kamran Iqbal or 0300 9998887"
                  aria-describedby="officer-search-status"
                  className={cn("pl-8", FOCUS_RING)}
                />
              </div>
            </div>

            <div id="officer-search-status" aria-live="polite" className={cn(showResultsArea && "min-h-48")}>
              {!showResultsArea && <p className="text-sm text-muted-foreground">Type at least 2 characters. We search every officer on AgroSphere, not just yours.</p>}
              {showResultsArea && searching && (
                <ul className="flex flex-col gap-2" aria-label="Searching">
                  {[0, 1, 2].map((i) => (
                    <li key={i} className="flex h-14 items-center gap-3 rounded-lg border p-2">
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
                <ul className="flex flex-col gap-2">
                  {results.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 rounded-lg border p-2">
                      <OfficerAvatar name={r.name} image={r.image} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{r.name}</p>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {r.specializations.slice(0, 3).map((s) => (
                            <Badge key={s} variant="secondary" className="bg-muted text-foreground">
                              {s}
                            </Badge>
                          ))}
                          {r.specializations.length === 0 && <span className="text-xs text-muted-foreground">No specializations listed</span>}
                        </div>
                      </div>
                      {r.alreadyListed ? (
                        <span className="shrink-0 text-xs text-muted-foreground">Already listed</span>
                      ) : (
                        <Button type="button" size="sm" variant="outline" onClick={() => pick(r)} className={cn("shrink-0", FOCUS_RING)} aria-label={`List ${r.name}`}>
                          List this Officer
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {showResultsArea && !searching && !searchError && results && results.length > 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  Can&apos;t find them?{" "}
                  <button type="button" onClick={startCreate} className={cn("rounded-sm font-medium text-primary underline underline-offset-4", FOCUS_RING)}>
                    Create new
                  </button>
                </p>
              )}
            </div>
          </div>
        )}

        {/* ---------------------------------------------------------------- create */}
        {step === "create" && (
          <form onSubmit={submitCreate} className="flex flex-col gap-4" noValidate>
            <button
              type="button"
              onClick={() => {
                setError(null);
                skipAutoExpandFor.current = query.trim();
                setStep("search");
              }}
              className={cn("inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to search
            </button>
            {autoExpanded && (
              <p role="status" className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
                No matching officer found — create a new one below.
              </p>
            )}

            <div className="flex items-center gap-3">
              {newOfficer.image ? (
                <OfficerAvatar name={newOfficer.name || "?"} image={newOfficer.image} className="h-14 w-14" />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-dashed text-muted-foreground" aria-hidden="true">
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
                  <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()} className={FOCUS_RING}>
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
                    <Button type="button" size="sm" variant="ghost" onClick={() => setNewOfficer((c) => ({ ...c, image: null }))} className={FOCUS_RING}>
                      Remove
                    </Button>
                  )}
                </div>
                {err("image") ? <p role="alert" className="text-sm text-destructive">{err("image")}</p> : <p className="text-xs text-muted-foreground">Optional. PNG, JPEG or WEBP, up to 5 MB.</p>}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="officer-name">Full name</Label>
              <Input
                id="officer-name"
                autoFocus
                value={newOfficer.name}
                maxLength={120}
                onChange={(e) => {
                  setNewOfficer({ ...newOfficer, name: e.target.value });
                  clearError("name");
                }}
                aria-invalid={!!err("name") || undefined}
                className={fieldCls("name")}
              />
              {err("name") && <p className="text-sm text-destructive">{err("name")}</p>}
            </div>

            <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="officer-phone">Phone</Label>
                <Input
                  id="officer-phone"
                  type="tel"
                  value={newOfficer.phone}
                  onChange={(e) => {
                    setNewOfficer({ ...newOfficer, phone: e.target.value });
                    clearError("phone");
                  }}
                  aria-invalid={!!err("phone") || undefined}
                  className={fieldCls("phone")}
                />
                {err("phone") && <p className="text-sm text-destructive">{err("phone")}</p>}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="officer-whatsapp">WhatsApp</Label>
                <Input
                  id="officer-whatsapp"
                  type="tel"
                  value={newOfficer.whatsapp}
                  onChange={(e) => {
                    setNewOfficer({ ...newOfficer, whatsapp: e.target.value });
                    clearError("whatsapp");
                  }}
                  aria-invalid={!!err("whatsapp") || undefined}
                  className={fieldCls("whatsapp")}
                />
                {err("whatsapp") ? <p className="text-sm text-destructive">{err("whatsapp")}</p> : <p className="text-xs text-muted-foreground">Optional.</p>}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="officer-experience">Experience</Label>
              <Input
                id="officer-experience"
                value={newOfficer.experience}
                maxLength={60}
                placeholder="e.g. 15 years"
                onChange={(e) => {
                  setNewOfficer({ ...newOfficer, experience: e.target.value });
                  clearError("experience");
                }}
                aria-invalid={!!err("experience") || undefined}
                className={fieldCls("experience")}
              />
              {err("experience") && <p className="text-sm text-destructive">{err("experience")}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="officer-spec">Specializations</Label>
              <Input
                id="officer-spec"
                value={specInput}
                maxLength={40}
                placeholder="Type one and press Enter, e.g. Soil Health"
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
                aria-invalid={!!err("specializations") || undefined}
                className={fieldCls("specializations")}
              />
              {newOfficer.specializations.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Specializations added">
                  {newOfficer.specializations.map((s) => (
                    <li key={s} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs">
                      {s}
                      <button
                        type="button"
                        aria-label={`Remove ${s}`}
                        onClick={() => setNewOfficer((c) => ({ ...c, specializations: c.specializations.filter((x) => x !== s) }))}
                        className={cn("rounded-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {err("specializations") && <p className="text-sm text-destructive">{err("specializations")}</p>}
            </div>

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
              <Button type="submit" disabled={uploading} className={FOCUS_RING}>
                Continue
              </Button>
            </DialogFooter>
          </form>
        )}

        {/* ---------------------------------------------------------------- listing-details */}
        {step === "listing-details" && (
          <form onSubmit={submitListing} className="flex flex-col gap-4" noValidate>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSubmitError(null);
                setStep(selected ? "search" : "create");
              }}
              className={cn("inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {selected ? "Back to search" : "Back to officer details"}
            </button>
            <div className="flex items-center gap-3 rounded-lg bg-muted/50 p-3">
              <OfficerAvatar name={summaryName} image={summaryImage} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{summaryName}</p>
                <p className="text-xs text-muted-foreground">{selected ? "Existing officer on AgroSphere" : "New officer"}</p>
              </div>
            </div>

            <ListingFields values={listing} onChange={setListing} error={error} onClearError={clearError} idPrefix="add-listing" autoFocusRole />

            <div className="flex flex-col gap-1.5">
              <label className="flex items-start gap-2.5 text-sm">
                <Checkbox
                  checked={consent}
                  onCheckedChange={(v) => {
                    setConsent(!!v);
                    clearError("consent");
                  }}
                  aria-invalid={!!err("consent") || undefined}
                  className={cn("mt-0.5", FOCUS_RING)}
                />
                <span>I confirm this officer has agreed to be listed on our storefront.</span>
              </label>
              {err("consent") && (
                <p role="alert" className="text-sm text-destructive">
                  {err("consent")}
                </p>
              )}
            </div>

            {submitError && (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {submitError}
              </p>
            )}

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="ghost" className={FOCUS_RING} />}>Cancel</DialogClose>
              <Button type="submit" disabled={submitting} className={FOCUS_RING}>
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
