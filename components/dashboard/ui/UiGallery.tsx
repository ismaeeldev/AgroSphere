"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Label } from "@/components/ui/label";
import { Section } from "@/components/dashboard/ui/GallerySection";
import { GalleryForms } from "@/components/dashboard/ui/GalleryForms";
import { GalleryCharts } from "@/components/dashboard/ui/GalleryCharts";
import { GalleryTables } from "@/components/dashboard/ui/GalleryTables";
import { GalleryOverlays } from "@/components/dashboard/ui/GalleryOverlays";
import { StatusBadge } from "@/components/shared/StatusBadge";

const BUTTONS = ["default", "outline", "secondary", "ghost", "destructive", "link"] as const;

/** Every shared primitive in its states. Density toggle scales spacing via the data-density attribute on the wrapper. */
export function UiGallery() {
  const [dense, setDense] = useState(false);
  return (
    <div className={dense ? "space-y-3 [&_section]:p-3" : "space-y-6"} data-density={dense ? "compact" : "comfortable"}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">UI gallery</h1>
        <div className="flex items-center gap-2">
          <Switch id="dens" checked={dense} onCheckedChange={setDense} aria-label="Compact density" />
          <Label htmlFor="dens">Compact</Label>
        </div>
      </div>
      <Section title="Buttons">
        <div className="flex flex-wrap gap-2">
          {BUTTONS.map((v) => <Button key={v} variant={v}>{v}</Button>)}
          <Button disabled>disabled</Button>
          <Button aria-busy="true" disabled>Saving…</Button>
        </div>
      </Section>
      <Section title="Badges and status">
        <div className="flex flex-wrap items-center gap-2">
          {(["default", "secondary", "destructive", "outline"] as const).map((v) => <Badge key={v} variant={v}>{v}</Badge>)}
          <StatusBadge status="active" />
        </div>
      </Section>
      <Section title="Alerts">
        <div className="grid gap-2 md:grid-cols-2">
          {(["default", "info", "success", "warning", "destructive"] as const).map((v) => (
            <Alert key={v} variant={v}><AlertTitle>{v}</AlertTitle><AlertDescription>A long description that wraps onto more than one line to check the layout.</AlertDescription></Alert>
          ))}
        </div>
      </Section>
      <Section title="Inputs">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="g1">Default</Label><Input id="g1" placeholder="Placeholder" /></div>
          <div className="space-y-1"><Label htmlFor="g2">Disabled</Label><Input id="g2" disabled defaultValue="Disabled" /></div>
          <div className="space-y-1"><Label htmlFor="g3">Error</Label><Input id="g3" aria-invalid="true" aria-describedby="g3e" defaultValue="bad" /><p id="g3e" className="text-xs text-destructive">This value is not valid.</p></div>
          <div className="space-y-1 md:col-span-3"><Label htmlFor="g4">Textarea</Label><Textarea id="g4" /></div>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm"><Checkbox /> Checkbox</label>
          <label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked /> Checked</label>
          <label className="flex items-center gap-2 text-sm"><Checkbox disabled /> Disabled</label>
          <Switch aria-label="Switch" /><Switch defaultChecked aria-label="Switch on" /><Switch disabled aria-label="Switch disabled" />
        </div>
      </Section>
      <GalleryForms />
      <Section title="Loading">
        <div className="space-y-2"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-3/4" /><Progress value={60} aria-label="Progress" /></div>
      </Section>
      <GalleryTables />
      <GalleryCharts />
      <GalleryOverlays />
    </div>
  );
}
