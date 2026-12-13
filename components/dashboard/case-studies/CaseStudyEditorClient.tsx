"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, X } from "lucide-react";
import { StaleEditBanner, isStaleEdit } from "@/components/dashboard/forms/StaleEditBanner";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  CASE_STUDIES_PATH,
  MAX_TAGS,
  TEXT_LIMITS,
  caseStudyTitle,
  missingPublishFields,
  normalizeTags,
  type CaseStudyDetailDTO,
  type LinkedProductDTO,
} from "@/lib/case-studies/shared";
import { Field, FieldError, useFocusFirstInvalid } from "@/components/dashboard/ui/Field";
import { UnsavedChangesGuard } from "@/components/shared/UnsavedChangesGuard";
import { ImageUploadSlot } from "./ImageUploadSlot";
import { ProductCombobox } from "./ProductCombobox";
import { TimelineBuilder, newTimelineKey, type TimelineDraftEntry } from "./TimelineBuilder";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

interface FormState {
  crop: string;
  location: string;
  duration: string;
  problem: string;
  solution: string;
  result: string;
  tags: string[];
  farmerName: string;
  farmerAvatarUrl: string | null;
  product: LinkedProductDTO | null;
  yieldIncrease: string;
  beforeImageUrl: string | null;
  afterImageUrl: string | null;
  successRate: number;
  timeline: TimelineDraftEntry[];
}

function fromDTO(dto?: CaseStudyDetailDTO): FormState {
  return {
    crop: dto?.crop ?? "",
    location: dto?.location ?? "",
    duration: dto?.duration ?? "",
    problem: dto?.problem ?? "",
    solution: dto?.solution ?? "",
    result: dto?.result ?? "",
    tags: dto?.tags ?? [],
    farmerName: dto?.farmerName ?? "",
    farmerAvatarUrl: dto?.farmerAvatarUrl ?? null,
    product: dto?.product ?? null,
    yieldIncrease: dto?.yieldIncrease ?? "",
    beforeImageUrl: dto?.beforeImageUrl ?? null,
    afterImageUrl: dto?.afterImageUrl ?? null,
    successRate: dto?.successRate ?? 0,
    timeline: (dto?.timeline ?? []).map((t) => ({ key: newTimelineKey(), day: t.day, title: t.title, description: t.description })),
  };
}

/** Everything that is persisted, in a stable shape, for dirty-checking and for the request body. */
function toPayload(f: FormState) {
  return {
    crop: f.crop.trim(),
    location: f.location.trim(),
    duration: f.duration.trim(),
    problem: f.problem.trim(),
    solution: f.solution.trim(),
    result: f.result.trim(),
    tags: f.tags,
    farmerName: f.farmerName.trim(),
    farmerAvatarUrl: f.farmerAvatarUrl,
    productId: f.product?.id ?? null,
    yieldIncrease: f.yieldIncrease.trim() || null,
    beforeImageUrl: f.beforeImageUrl,
    afterImageUrl: f.afterImageUrl,
    successRate: f.successRate,
    timeline: f.timeline.map((t) => ({ day: t.day === "" ? NaN : t.day, title: t.title.trim(), description: t.description.trim() })),
  };
}

export function CaseStudyEditorClient({ initial }: { initial?: CaseStudyDetailDTO }) {
  const router = useRouter();
  const [id, setId] = useState<string | null>(initial?.id ?? null);
  // Optimistic-concurrency token: the case study's updatedAt as this editor last saw it. A save is refused (409) when someone else saved since.
  const [version, setVersion] = useState<string | null>(initial?.updatedAt ?? null);
  const [stale, setStale] = useState(false);
  const overwriteRef = useRef(false);
  const [form, setForm] = useState<FormState>(() => fromDTO(initial));
  const [isPublished, setIsPublished] = useState(initial?.isPublished ?? false);
  const [everPublished, setEverPublished] = useState(initial?.everPublished ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [timelineErrors, setTimelineErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const busyRef = useRef(false);
  const { formRef, requestFocus } = useFocusFirstInvalid();
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(toPayload(fromDTO(initial))));

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!(key in e)) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };

  const payloadJson = useMemo(() => JSON.stringify(toPayload(form)), [form]);
  const dirty = payloadJson !== savedSnapshot || id === null;
  const uploading = uploads > 0;
  const busy = saving || publishing;

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (payloadJson !== savedSnapshot) e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [payloadJson, savedSnapshot]);

  const onUploadBusy = (b: boolean) => setUploads((n) => Math.max(0, n + (b ? 1 : -1)));

  /** Client-side checks that mirror the server's; returns the request body or null (errors set). */
  function validate(): ReturnType<typeof toPayload> | null {
    const next: Record<string, string> = {};
    const tl: Record<string, string> = {};
    if (!form.crop.trim()) next.crop = "Crop is required.";
    if (!form.location.trim()) next.location = "Location is required.";
    form.timeline.forEach((t, i) => {
      if (t.day === "" || !Number.isInteger(t.day) || t.day < 0 || t.day > 3650) tl[t.key] = `Entry ${i + 1}: enter a whole day number from 0 to 3650.`;
      else if (!t.title.trim()) tl[t.key] = `Entry ${i + 1}: add a title.`;
    });
    setErrors(next);
    setTimelineErrors(tl);
    if (Object.keys(next).length || Object.keys(tl).length) {
      toast.error(Object.values(next)[0] ?? Object.values(tl)[0]);
      requestFocus();
      return null;
    }
    return toPayload(form);
  }

  /** Persists the form (POST on first save, PATCH after). Returns the saved id, or null on failure. */
  async function persist(): Promise<string | null> {
    const payload = validate();
    if (!payload) return null;
    const sendVersion = id && version && !overwriteRef.current;
    const res = await fetch(id ? `/api/dashboard/case-studies/${id}` : "/api/dashboard/case-studies", {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sendVersion ? { ...payload, expectedVersion: version } : payload),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (isStaleEdit(res.status, body)) setStale(true);
      const apiErr = parseApiError(body);
      if (typeof apiErr.field === "string") setErrors((e) => ({ ...e, [apiErr.field as string]: apiErr.message }));
      throw apiErr;
    }
    const dto = body.caseStudy as CaseStudyDetailDTO;
    setStale(false);
    setVersion(dto.updatedAt);
    setSavedSnapshot(JSON.stringify(toPayload({ ...form, product: dto.product })));
    setForm((f) => ({ ...f, product: dto.product }));
    setId(dto.id);
    setIsPublished(dto.isPublished);
    setEverPublished(dto.everPublished);
    return dto.id;
  }

  async function onSave() {
    if (busyRef.current || uploading) return;
    busyRef.current = true;
    setSaving(true);
    try {
      const wasNew = id === null;
      const savedId = await persist();
      if (!savedId) return;
      toast.success(wasNew ? "Draft saved." : "Changes saved.");
      if (wasNew) router.replace(`${CASE_STUDIES_PATH}/${savedId}/edit`);
      else router.refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't save — check your connection and try again."));
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  function onPublishClick() {
    if (busyRef.current || uploading) return;
    // Same minimum bar the server enforces: show it inline before bothering the user with a dialog.
    const missing = missingPublishFields({
      yieldIncrease: form.yieldIncrease.trim() || null,
      beforeImageUrl: form.beforeImageUrl,
      afterImageUrl: form.afterImageUrl,
    });
    if (missing.length > 0) {
      const next: Record<string, string> = {};
      for (const m of missing) next[m.field] = `Add the ${m.label} to publish.`;
      setErrors((e) => ({ ...e, ...next }));
      toast.error(`Add the ${missing.map((m) => m.label).join(", ")} before publishing.`);
      requestFocus();
      return;
    }
    if (!validate()) return;
    setConfirmPublish(true);
  }

  async function doPublish() {
    if (busyRef.current) return;
    busyRef.current = true;
    setPublishing(true);
    try {
      const savedId = await persist();
      if (!savedId) return;
      const res = await fetch(`/api/dashboard/case-studies/${savedId}/publish`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const apiErr = parseApiError(body);
        if (typeof apiErr.field === "string") setErrors((e) => ({ ...e, [apiErr.field as string]: apiErr.message }));
        throw apiErr;
      }
      const dto = body.caseStudy as CaseStudyDetailDTO;
      setVersion(dto.updatedAt);
      setIsPublished(dto.isPublished);
      setEverPublished(dto.everPublished);
      toast.success("Case study published. It is now visible on your storefront.");
      if (!initial?.id) router.replace(`${CASE_STUDIES_PATH}/${savedId}/edit`);
      else router.refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't publish — check your connection and try again."));
    } finally {
      busyRef.current = false;
      setPublishing(false);
      setConfirmPublish(false);
    }
  }

  async function doUnpublish() {
    if (busyRef.current || !id) return;
    busyRef.current = true;
    setPublishing(true);
    try {
      const res = await fetch(`/api/dashboard/case-studies/${id}/unpublish`, { method: "POST" });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      if (body?.caseStudy?.updatedAt) setVersion(body.caseStudy.updatedAt);
      setIsPublished(false);
      toast.success("Case study unpublished. It is hidden from your storefront.");
      router.refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't unpublish — check your connection and try again."));
    } finally {
      busyRef.current = false;
      setPublishing(false);
    }
  }

  function addTag(raw: string) {
    const merged = normalizeTags([...form.tags, ...raw.split(",")]);
    if (merged.length > MAX_TAGS) {
      setErrors((e) => ({ ...e, tags: `Use at most ${MAX_TAGS} tags.` }));
      return;
    }
    if (merged.some((t) => t.length > TEXT_LIMITS.tag)) {
      setErrors((e) => ({ ...e, tags: `Each tag can be at most ${TEXT_LIMITS.tag} characters.` }));
      return;
    }
    set("tags", merged);
    setTagDraft("");
  }

  const title = form.crop.trim() && form.location.trim() ? caseStudyTitle(form) : id ? "Edit case study" : "New case study";

  return (
    <form
      ref={formRef}
      className="flex min-w-0 flex-col gap-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
    >
      <UnsavedChangesGuard dirty={payloadJson !== savedSnapshot && !saving} />
      {stale && (
        <StaleEditBanner
          message="Someone else saved this case study since you opened it. Reload to see their version, or save yours to replace it."
          onReload={() => window.location.reload()}
          onOverwrite={() => { overwriteRef.current = true; void onSave().finally(() => { overwriteRef.current = false; }); }}
          busy={saving}
        />
      )}
      <div className="space-y-2.5">
        <Link
          href={CASE_STUDIES_PATH}
          onClick={(e) => {
            if (payloadJson !== savedSnapshot) {
              e.preventDefault();
              setConfirmLeave(true);
            }
          }}
          className={`inline-flex w-fit items-center gap-1.5 rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1 text-xs font-medium text-muted-foreground outline-none transition-colors duration-150 hover:bg-muted/60 hover:text-foreground motion-reduce:transition-none ${FOCUS_RING}`}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Case Studies
        </Link>
        <div className="flex items-center gap-2.5 pb-1">
          <span aria-hidden="true" className="h-6 w-1 shrink-0 rounded-full bg-primary-ink sm:h-7" />
          <h1 className="font-heading text-xl font-semibold tracking-[-0.015em] text-foreground text-balance sm:text-2xl">{title}</h1>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:items-start">
        {/* Narrative fields first in the DOM so Crop/Location lead on small screens and tab order matches the
            visual order; the summary rail follows, and lg:col-start-3 / row-start-1 puts it on the right. */}
        <div className="space-y-6 lg:col-span-2 lg:col-start-1 lg:row-start-1">
          <Card className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
            <CardHeader className="border-b border-border/60 bg-muted/20 pb-3.5">
              <CardTitle className="text-sm font-semibold tracking-tight text-foreground">The story</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Crop" required error={errors.crop}>
                  {(p) => <Input {...p} value={form.crop} maxLength={TEXT_LIMITS.crop} placeholder="Rice" onChange={(e) => set("crop", e.target.value)} />}
                </Field>
                <Field label="Location" required error={errors.location}>
                  {(p) => <Input {...p} value={form.location} maxLength={TEXT_LIMITS.location} placeholder="Punjab" onChange={(e) => set("location", e.target.value)} />}
                </Field>
                <Field label="Duration" optional>
                  {(p) => <Input {...p} value={form.duration} maxLength={TEXT_LIMITS.duration} placeholder="45 days" onChange={(e) => set("duration", e.target.value)} />}
                </Field>
              </div>

              {(
                [
                  ["problem", "Problem", "What was the farmer struggling with?"],
                  ["solution", "Solution", "What was done to fix it?"],
                  ["result", "Result", "What changed afterwards?"],
                ] as const
              ).map(([key, label, placeholder]) => (
                <Field key={key} label={label} hint={`${form[key].length} / ${TEXT_LIMITS[key]}`}>
                  {(p) => (
                    <Textarea {...p} rows={4} value={form[key]} maxLength={TEXT_LIMITS[key]} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} />
                  )}
                </Field>
              ))}
            </CardContent>
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
            <CardHeader className="border-b border-border/60 bg-muted/20 pb-3.5">
              <CardTitle className="text-sm font-semibold tracking-tight text-foreground">Product, tags and farmer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <div className="space-y-1.5">
                <Label htmlFor="productId">Product used</Label>
                <ProductCombobox
                  id="productId"
                  value={form.product}
                  onChange={(p) => {
                    set("product", p);
                  }}
                />
                {form.product?.archived && (
                  <p className="text-sm italic text-muted-foreground" role="status">
                    This product has since been archived. The public page will show its name and photo without a Buy Now link.
                  </p>
                )}
                <FieldError id="cs-productId-error">{errors.productId}</FieldError>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tags">Tags</Label>
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-muted/15 px-2.5 py-1.5 shadow-2xs transition-colors duration-150 focus-within:border-ring focus-within:bg-background focus-within:ring-3 focus-within:ring-ring/50 motion-reduce:transition-none">
                  {form.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="h-6 gap-1 rounded-md border border-border/70 bg-muted/70 pr-1 text-xs font-medium text-foreground shadow-2xs">
                      {t}
                      <button
                        type="button"
                        aria-label={`Remove tag ${t}`}
                        onClick={() => set("tags", form.tags.filter((x) => x !== t))}
                        className={`rounded-full p-0.5 outline-none transition-colors duration-150 hover:bg-background motion-reduce:transition-none ${FOCUS_RING}`}
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </Badge>
                  ))}
                  <input
                    id="tags"
                    aria-invalid={errors.tags ? true : undefined}
                    value={tagDraft}
                    placeholder={form.tags.length ? "" : "e.g. rice, blight, organic"}
                    className="min-w-32 flex-1 bg-transparent py-0.5 text-base outline-none placeholder:text-muted-foreground md:text-sm"
                    onChange={(e) => {
                      if (e.target.value.includes(",")) addTag(e.target.value);
                      else setTagDraft(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (tagDraft.trim()) addTag(tagDraft);
                      } else if (e.key === "Backspace" && !tagDraft && form.tags.length) {
                        set("tags", form.tags.slice(0, -1));
                      }
                    }}
                    onBlur={() => tagDraft.trim() && addTag(tagDraft)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">Press Enter or comma to add. Farmers can filter case studies by these.</p>
                <FieldError id="cs-tags-error">{errors.tags}</FieldError>
              </div>

              <div className="grid items-start gap-4 sm:grid-cols-[1fr_auto]">
                <Field label="Farmer name" optional>
                  {(p) => <Input {...p} value={form.farmerName} maxLength={TEXT_LIMITS.farmerName} placeholder="Name shown with the testimonial" onChange={(e) => set("farmerName", e.target.value)} />}
                </Field>
                <ImageUploadSlot
                  label="Farmer photo"
                  variant="avatar"
                  value={form.farmerAvatarUrl}
                  onChange={(u) => set("farmerAvatarUrl", u)}
                  onBusyChange={onUploadBusy}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6 lg:col-span-1 lg:col-start-3 lg:row-start-1" aria-label="Case study summary">
          <Card className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
            <CardHeader className="border-b border-border/60 bg-muted/20 pb-3.5">
              <CardTitle className="text-sm font-semibold tracking-tight text-foreground">Before / after photos</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <div className="grid grid-cols-2 gap-4">
                <ImageUploadSlot
                  label="Before image"
                  value={form.beforeImageUrl}
                  onChange={(u) => set("beforeImageUrl", u)}
                  error={errors.beforeImageUrl}
                  onBusyChange={onUploadBusy}
                />
                <ImageUploadSlot
                  label="After image"
                  value={form.afterImageUrl}
                  onChange={(u) => set("afterImageUrl", u)}
                  error={errors.afterImageUrl}
                  onBusyChange={onUploadBusy}
                />
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
            <CardContent className="space-y-3.5 pt-5">
              <Field label="Yield increase" hint="Shown as a green badge, for example +34%." error={errors.yieldIncrease}>
                {(p) => (
                  <Input
                    {...p}
                    aria-describedby={`${p["aria-describedby"] ?? ""} yield-notice`.trim()}
                    value={form.yieldIncrease}
                    maxLength={TEXT_LIMITS.yieldIncrease}
                    placeholder="+34%"
                    onChange={(e) => set("yieldIncrease", e.target.value)}
                    className="font-mono text-sm font-semibold"
                  />
                )}
              </Field>
              {/* Persistent, non-dismissible legal reminder: not a validation, shown on every edit. */}
              <p id="yield-notice" role="note" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-foreground shadow-2xs">
                Efficacy claims must be substantiated — retain supporting records per your Terms of Service agreement.
              </p>

              <div className="space-y-2 pt-1">
                <Label htmlFor="successRate">Success rate</Label>
                <div className="flex items-center gap-3">
                  <Slider
                    aria-label="Success rate"
                    min={0}
                    max={100}
                    step={1}
                    value={form.successRate}
                    onValueChange={(v) => set("successRate", Array.isArray(v) ? v[0] : v)}
                  />
                  <output id="successRate" aria-live="off" className="w-14 shrink-0 rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-center font-mono text-xs font-semibold tabular-nums text-foreground">
                    {form.successRate}%
                  </output>
                </div>
                <p className="text-xs text-muted-foreground">Leave at 0% to hide the confidence bar on the public page.</p>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
            <CardContent className="space-y-3.5 pt-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Status</span>
                <Badge className={isPublished ? "rounded-full border border-success/30 bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success-ink shadow-2xs" : "rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-muted-foreground"} data-testid="status-badge">
                  {isPublished ? "Published" : "Draft"}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isPublished
                  ? "Live on your storefront."
                  : id === null
                    ? "Not saved yet. Drafts are never visible on your storefront."
                    : everPublished
                      ? "Hidden from your storefront. It was published before, so it can no longer be permanently deleted."
                      : "Not visible on your storefront."}
              </p>

              <div className="flex flex-col gap-2 pt-1">
                <Button type="submit" loading={saving} disabled={busy || uploading || (!dirty && id !== null)} className={`rounded-xl shadow-xs transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING}`}>
                  {saving ? "Saving..." : id === null ? "Save draft" : "Save changes"}
                </Button>
                {isPublished ? (
                  <Button type="button" variant="outline" loading={publishing} disabled={busy || uploading} onClick={() => void doUnpublish()} className={`rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING}`}>
                    {publishing ? "Unpublishing..." : "Unpublish"}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" loading={publishing} disabled={busy || uploading} onClick={onPublishClick} className={`rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING}`}>
                    {publishing ? "Publishing..." : "Publish"}
                  </Button>
                )}
              </div>
              {uploading && <p className="text-xs text-muted-foreground">Waiting for the upload to finish...</p>}
              {isPublished && dirty && id !== null && (
                <p className="text-xs text-muted-foreground">You have unsaved changes. Save them to update the live page.</p>
              )}
              <p className="border-t border-border/60 pt-3 text-xs leading-relaxed text-muted-foreground">
                Your public case-study page always carries a fixed notice that individual results may vary and are not independently verified
                by AgroSphere. It is platform copy and can&apos;t be edited or removed.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>

      <div className="col-span-full">
        <Card className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs ring-0">
          <CardContent className="pt-5">
            <TimelineBuilder
              entries={form.timeline}
              onChange={(next) => {
                setForm((f) => ({ ...f, timeline: next }));
                setTimelineErrors({});
                setErrors((e) => {
                  if (!e.timeline) return e;
                  const n = { ...e };
                  delete n.timeline;
                  return n;
                });
              }}
              errors={timelineErrors}
            />
            <FieldError id="cs-timeline-error">{errors.timeline}</FieldError>
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={confirmLeave} onOpenChange={setConfirmLeave}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">You have edits that have not been saved. If you leave now they will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-border/80">Keep editing</AlertDialogCancel>
            <AlertDialogAction variant="destructive" className="rounded-xl transition-colors duration-150 motion-reduce:transition-none" onClick={() => router.push(CASE_STUDIES_PATH)}>Discard and leave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmPublish} onOpenChange={(o) => !publishing && setConfirmPublish(o)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Publish this case study?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">It will become visible on your storefront immediately.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={publishing} className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={publishing}
              className="rounded-xl transition-colors duration-150 motion-reduce:transition-none"
              onClick={(e) => {
                e.preventDefault();
                void doPublish();
              }}
            >
              {publishing && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Publish
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
