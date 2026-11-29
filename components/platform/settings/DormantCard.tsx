"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, failToast } from "./api";

// Dormant-tenant threshold (SRS 2.4.1 / 5.16). Fields PlatformSettings.dormantOrderThreshold / dormantWindowDays via 13.2's PUT
// /api/super-admin/analytics/dormant-rule ({ threshold, windowDays }). Live "would flag N tenants" preview is debounced (400 ms).
export function DormantCard({ initial }: { initial: { threshold: number; windowDays: number } }) {
  const [t, setT] = useState(String(initial.threshold));
  const [w, setW] = useState(String(initial.windowDays));
  const [count, setCount] = useState<number | null>(null);
  const [previewErr, setPreviewErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seq = useRef(0);
  const nt = Number(t), nw = Number(w);
  const valid = Number.isInteger(nt) && Number.isInteger(nw) && nt >= 1 && nt <= 1000 && nw >= 7 && nw <= 365;
  const dirty = nt !== saved.threshold || nw !== saved.windowDays;

  useEffect(() => {
    if (!valid) return;
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      const r = await api<{ count: number }>(`/api/super-admin/settings/dormant-preview?threshold=${nt}&windowDays=${nw}`, "GET");
      if (id !== seq.current) return;
      if (r.ok) { setCount(r.data.count); setPreviewErr(false); } else setPreviewErr(true);
    }, 400);
    return () => clearTimeout(timer);
  }, [nt, nw, valid]);

  async function save() {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    const r = await api("/api/super-admin/analytics/dormant-rule", "PUT", { threshold: nt, windowDays: nw });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Saved. The analytics dashboard uses it on its next load." } : { ok: false, text: r.message });
    if (r.ok) { setSaved({ threshold: nt, windowDays: nw }); toast.success("Dormant-tenant rule saved."); } else failToast(r);
  }

  return (
    <section aria-labelledby="dormant-h" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
      <h2 id="dormant-h" className="text-base font-semibold">Dormant-tenant threshold</h2>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <span>Flag tenants with fewer than</span>
        <div className="flex flex-col gap-1"><Label htmlFor="dm-t" className="sr-only">Minimum number of orders</Label><Input id="dm-t" type="number" inputMode="numeric" min={1} max={1000} value={t} onChange={(e) => setT(e.target.value)} className="min-h-11 w-24" aria-invalid={!(Number.isInteger(nt) && nt >= 1 && nt <= 1000)} aria-describedby="dm-status" /></div>
        <span>orders in the trailing</span>
        <div className="flex flex-col gap-1"><Label htmlFor="dm-w" className="sr-only">Trailing window in days</Label><Input id="dm-w" type="number" inputMode="numeric" min={7} max={365} value={w} onChange={(e) => setW(e.target.value)} className="min-h-11 w-24" aria-invalid={!(Number.isInteger(nw) && nw >= 7 && nw <= 365)} aria-describedby="dm-status" /></div>
        <span>days</span>
      </div>
      <div id="dm-status" role="status" aria-live="polite" className="min-h-6 text-sm">
        {!valid ? <span className="text-destructive">Orders must be 1-1000 and days 7-365.</span> : previewErr ? <span className="text-destructive">Could not compute the preview.</span> : count === null ? <span className="text-muted-foreground">Calculating…</span> : <span>{dirty ? "This setting would currently flag" : "Currently flagging"} {count} {count === 1 ? "tenant" : "tenants"}</span>}
      </div>
      <div className="flex items-center gap-3">
        <Button className="min-h-11" disabled={!valid || !dirty || busy} onClick={() => void save()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}Save</Button>
        {msg && <p className={msg.ok ? "text-sm" : "text-sm text-destructive"} role="status">{msg.text}</p>}
      </div>
    </section>
  );
}
