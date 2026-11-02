"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, MousePointer2, Navigation, Save, Trash2, Undo2 } from "lucide-react";
import { Container } from "@/components/shared/Container";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SavedFieldsList, fieldsQueryKey } from "@/components/storefront/field-mapping/SavedFieldsList";
import {
  fromGeoJsonPolygon, formatPerimeter, isSelfIntersecting, NAME_MAX, polygonAreaAcres, polygonPerimeterMeters,
  type FieldDTO, type LatLng,
} from "@/lib/field-mapping/shared";

const MapView = dynamic(() => import("./MapView"), {
  ssr: false,
  loading: () => <div className="flex h-full w-full items-center justify-center bg-muted text-sm text-muted-foreground">Loading map...</div>,
});

const LOGIN_URL = "/login?returnTo=/field-mapping";
const DRAFT_KEY = "agro-field-draft";

export function FieldMappingClient({ customerId, viewField }: { customerId: string | null; viewField: FieldDTO | null }) {
  const qc = useQueryClient();
  const [points, setPoints] = useState<LatLng[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [center, setCenter] = useState<[number, number]>([31.5204, 74.3587]);
  const [locating, setLocating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<FieldDTO | null>(null);

  const viewPoints = viewField ? fromGeoJsonPolygon(viewField.boundary) : null;
  const area = polygonAreaAcres(points);
  const perimeter = polygonPerimeterMeters(points);
  const crossing = points.length >= 4 && isSelfIntersecting(points);
  const canSave = points.length >= 3;
  const submitting = useRef(false);

  // Restore a guest's drawing after the login redirect.
  useEffect(() => {
    if (!customerId) return;
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      sessionStorage.removeItem(DRAFT_KEY);
      const d = JSON.parse(raw) as LatLng[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from sessionStorage
      if (Array.isArray(d) && d.length >= 3 && d.every((p) => typeof p?.lat === "number" && typeof p?.lng === "number")) { setPoints(d); toast.info("Your drawing was restored. Press Save Field to continue."); }
    } catch { /* storage unavailable */ }
  }, [customerId]);

  // "View" on a saved field: bring the map into view (the list sits below it).
  useEffect(() => {
    if (viewField) document.getElementById("field-tool")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  }, [viewField?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const locate = () => {
    if (!navigator.geolocation || !window.isSecureContext) { toast.error("Location is not available in this browser or connection."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setCenter([p.coords.latitude, p.coords.longitude]); setLocating(false); },
      (err) => { setLocating(false); toast.error(err.code === 1 ? "Location permission denied. Allow it in your browser settings." : "Could not get your location."); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const onSaveClick = () => {
    if (crossing) return;
    if (!customerId) {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(points)); } catch { /* ignore */ }
      window.location.href = LOGIN_URL; return;
    } // guest: login first, no row is ever created
    setError(null);
    setDialogOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving || submitting.current || crossing) return;
    submitting.current = true;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/storefront/field-mapping", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), points }),
      });
      if (res.status === 401) { window.location.href = LOGIN_URL; return; }
      const json = (await res.json().catch(() => null)) as { field?: FieldDTO; message?: string } | null;
      if (!res.ok || !json?.field) { setError(json?.message ?? "Could not save the field. Please try again."); return; }
      setSaved(json.field);
      setDialogOpen(false);
      setName("");
      setPoints([]);
      setIsDrawing(false);
      if (customerId) await qc.invalidateQueries({ queryKey: fieldsQueryKey(customerId) });
      toast.success("Field saved");
    } catch {
      setError("Network problem. Check your connection and try again.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  const analysis = saved?.simulatedAnalysis;

  return (
    <div className="pt-28 pb-20">
      <Container>
        <div className="page-rise mb-6">
          <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">Field Mapping</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Tap Draw boundary, then tap the map to place each corner of your field. Area and perimeter update as you go.
            {!customerId && " You can draw without an account; you will be asked to log in when you save."}
          </p>
        </div>

        <div id="field-tool" tabIndex={-1} className="scroll-mt-28 outline-none">
          <div className="grid grid-cols-2 gap-2 pb-3 sm:flex sm:flex-wrap sm:items-center [&_button]:h-11 sm:[&_button]:h-8">
            <Button variant={isDrawing ? "default" : "outline"} onClick={() => setIsDrawing((d) => !d)} aria-pressed={isDrawing}>
              {isDrawing ? <CheckCircle2 className="mr-1 h-4 w-4" /> : <MousePointer2 className="mr-1 h-4 w-4" />}
              {isDrawing ? "Finish drawing" : "Draw boundary"}
            </Button>
            <Button variant="outline" onClick={() => setPoints((p) => p.slice(0, -1))} disabled={points.length === 0}>
              <Undo2 className="mr-1 h-4 w-4" /> Undo point
            </Button>
            <Button variant="outline" onClick={() => { setPoints([]); setIsDrawing(false); }} disabled={points.length === 0}>
              <Trash2 className="mr-1 h-4 w-4" /> Clear
            </Button>
            <Button variant="outline" onClick={locate} disabled={locating}>
              <Navigation className="mr-1 h-4 w-4" /> {locating ? "Locating..." : "My location"}
            </Button>
            <Button onClick={onSaveClick} disabled={!canSave || crossing} className="col-span-2 sm:col-span-1 sm:ml-auto">
              <Save className="mr-1 h-4 w-4" /> Save Field
            </Button>
          </div>

          <p className="min-h-10 pb-2 text-sm sm:min-h-5 text-muted-foreground" aria-live="polite">
            {isDrawing
              ? points.length < 3 ? `Drawing: tap the map to place corner ${points.length + 1}. You need at least 3.` : "Keep tapping to add corners, then press Finish drawing."
              : points.length >= 3 ? "Boundary ready. Save it, or Draw boundary to add more corners." : "Press Draw boundary to start."}
          </p>
          <p className="min-h-5 pb-2 text-sm text-destructive" role={crossing ? "alert" : undefined}>
            {crossing ? "The boundary crosses itself. Undo a point or clear it and redraw." : ""}
          </p>
          <div className="relative isolate z-0 h-[55vh] min-h-[320px] overflow-hidden rounded-xl border">
            <MapView center={center} points={points} onAddPoint={(p) => setPoints((prev) => [...prev, p])} isDrawing={isDrawing} viewPoints={viewPoints} />
          </div>

          <div className="mt-3 grid grid-cols-3 gap-3 text-sm" aria-live="polite">
            <Card className="gap-0 p-3"><p className="text-xs text-muted-foreground">Points</p><p className="text-lg font-semibold">{points.length}</p></Card>
            <Card className="gap-0 p-3"><p className="text-xs text-muted-foreground">Area</p><p className="text-lg font-semibold">{canSave ? `${area.toFixed(2)} ac` : "-"}</p></Card>
            <Card className="gap-0 p-3"><p className="text-xs text-muted-foreground">Perimeter</p><p className="text-lg font-semibold">{canSave ? formatPerimeter(perimeter) : "-"}</p></Card>
          </div>
        </div>

        {viewField && (
          <p className="mt-3 text-sm text-muted-foreground">
            Showing saved field <span className="font-medium text-foreground">{viewField.name}</span> (highlighted in yellow): {viewField.areaAcres.toFixed(2)} acres.
          </p>
        )}

        {analysis && saved && (
          <Card className="mt-6 gap-2 p-5" role="status">
            <h2 className="font-semibold">{saved.name} saved. Simulated analysis</h2>
            <p className="text-xs text-muted-foreground">Simulated values for illustration. Not real satellite data.</p>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Crop health</dt><dd className="font-semibold">{analysis.health}%</dd></div>
              <div><dt className="text-muted-foreground">NDVI</dt><dd className="font-semibold">{analysis.ndvi.toFixed(2)}</dd></div>
              <div><dt className="text-muted-foreground">Moisture</dt><dd className="font-semibold">{analysis.moisture}%</dd></div>
              <div><dt className="text-muted-foreground">Risk</dt><dd className="font-semibold capitalize">{analysis.risk}</dd></div>
            </dl>
          </Card>
        )}

        <section className="mt-10" aria-labelledby="saved-fields-h">
          <h2 id="saved-fields-h" className="mb-4 text-xl font-semibold">Saved fields</h2>
          {customerId ? (
            <SavedFieldsList customerId={customerId} />
          ) : (
            <Card className="items-center gap-3 px-6 py-8 text-center">
              <p className="text-sm text-muted-foreground">Log in to save fields and see them here.</p>
              <Button className="h-11 sm:h-8" onClick={() => { window.location.href = LOGIN_URL; }}>Log in</Button>
            </Card>
          )}
        </section>
      </Container>

      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!saving) setDialogOpen(o); }}>
        <DialogContent className="max-w-sm">
          <form onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Save field</DialogTitle>
              <DialogDescription>{area.toFixed(2)} acres · {formatPerimeter(perimeter)}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="field-name">Field name <span aria-hidden className="text-destructive">*</span></Label>
              <Input id="field-name" value={name} maxLength={NAME_MAX} required placeholder="e.g. North Plot" onChange={(e) => setName(e.target.value)} autoFocus className="h-11 sm:h-8" />
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            </div>
            <DialogFooter>
              <Button type="submit" className="h-11 sm:h-8" disabled={!name.trim() || saving}>{saving ? "Saving..." : "Save"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
