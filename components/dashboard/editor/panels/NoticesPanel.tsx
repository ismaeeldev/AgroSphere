"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorCode } from "@/lib/editor/api-client";
import { t } from "@/lib/editor/strings";
import { toast } from "@/lib/toast";

// 17.11 Notices: the store notice (announcement bar): text, link, end date, variant. Owner / admin only (the shell does not mount this for a content manager;
// the route also answers 403). Dates are the store's local time (the route returns its timezone).
type Ann = { text: string | null; link: string | null; endsAt: string | null; variant: string | null; timezone?: string; version: string };
const VARIANTS = [["", "notices.variant.none"], ["info", "notices.variant.info"], ["offer", "notices.variant.offer"], ["warning", "notices.variant.warning"]] as const;
const toLocalInput = (iso: string | null) => (iso ? iso.slice(0, 16) : "");

export function NoticesPanel({ allowed, readOnly }: { allowed: boolean; readOnly: boolean }) {
  const id = useId();
  const [ann, setAnn] = useState<Ann | null>(null);
  const [form, setForm] = useState({ text: "", link: "", endsAt: "", variant: "" });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void api<Ann>("GET", "/api/dashboard/settings/policies/announcement").then((r) => {
      if (!live) return;
      if (!r.ok || !r.body) return setState("error");
      setAnn(r.body);
      setForm({ text: r.body.text ?? "", link: r.body.link ?? "", endsAt: toLocalInput(r.body.endsAt), variant: r.body.variant ?? "" });
      setState("ready");
    });
    return () => { live = false; };
  }, [allowed]);

  if (!allowed) return <p className="text-sm text-muted-foreground" data-testid="notices-owner-only">{t("notices.ownerOnly")}</p>;
  if (state === "loading") return <p className="text-sm text-muted-foreground" role="status">{t("notices.loading")}</p>;
  if (state === "error" || !ann) return <p className="text-sm text-destructive" role="alert">{t("notices.failed")}</p>;

  const save = async () => {
    setBusy(true);
    setFieldErr({});
    const r = await api<{ version?: string; error?: { field?: string; message?: string } }>("PATCH", "/api/dashboard/settings/policies/announcement", {
      text: form.text.trim() || null, link: form.link.trim() || null, endsAt: form.endsAt || null, variant: form.variant || null, expectedVersion: ann.version,
    });
    setBusy(false);
    if (r.ok) {
      setAnn({ ...ann, version: r.body?.version ?? ann.version });
      return void toast.success(t("notices.saved"));
    }
    if (errorCode(r) === "stale_edit") return void toast.error(t("notices.stale"));
    const e = r.body?.error;
    if (e?.field && e.message) setFieldErr({ [e.field]: e.message });
    else toast.error(t("notices.failed"));
  };
  const input = "min-h-8 max-md:min-h-11 w-full rounded-md border bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";
  const err = (f: string) => (fieldErr[f] ? <p id={`${id}-${f}-err`} role="alert" className="text-xs text-destructive">{fieldErr[f]}</p> : null);
  return (
    <div className="flex flex-col gap-3" data-testid="notices-panel">
      <h3 className="text-sm font-medium">{t("notices.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("notices.intro")}</p>
      <div className="flex flex-col gap-1"><label htmlFor={`${id}-text`} className="text-sm">{t("notices.text")}</label><Input id={`${id}-text`} value={form.text} maxLength={200} disabled={readOnly} aria-invalid={fieldErr.text ? true : undefined} aria-describedby={fieldErr.text ? `${id}-text-err` : undefined} className={input} onChange={(e) => setForm({ ...form, text: e.target.value })} />{err("text")}</div>
      <div className="flex flex-col gap-1"><label htmlFor={`${id}-link`} className="text-sm">{t("notices.link")}</label><Input id={`${id}-link`} value={form.link} maxLength={300} inputMode="url" disabled={readOnly} aria-invalid={fieldErr.link ? true : undefined} aria-describedby={fieldErr.link ? `${id}-link-err` : undefined} className={input} onChange={(e) => setForm({ ...form, link: e.target.value })} />{err("link")}</div>
      <div className="flex flex-col gap-1"><label htmlFor={`${id}-ends`} className="text-sm">{t("notices.ends")}</label><input id={`${id}-ends`} type="datetime-local" value={form.endsAt} disabled={readOnly} aria-invalid={fieldErr.endsAt ? true : undefined} aria-describedby={fieldErr.endsAt ? `${id}-endsAt-err` : undefined} className={input} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />{err("endsAt")}</div>
      <div className="flex flex-col gap-1"><label htmlFor={`${id}-variant`} className="text-sm">{t("notices.variant")}</label>
        <select id={`${id}-variant`} value={form.variant} disabled={readOnly} className={input} onChange={(e) => setForm({ ...form, variant: e.target.value })}>
          {VARIANTS.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}
        </select>{err("variant")}</div>
      <Button size="sm" className="self-start" disabled={readOnly || busy} onClick={() => void save()}>{t("notices.save")}</Button>
    </div>
  );
}
