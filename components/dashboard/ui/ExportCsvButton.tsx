"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Downloads a CSV string that the caller built from the same data the chart plots (see lib/dashboard/chart-export.ts). */
export function ExportCsvButton({ csv, filename, label = "Export CSV", disabled }: { csv: string; filename: string; label?: string; disabled?: boolean }) {
  function download() {
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={download} disabled={disabled} className="min-h-11 rounded-lg border-border/80 text-xs font-medium shadow-2xs transition-colors duration-150 hover:border-border sm:min-h-8 motion-reduce:transition-none">
      <Download className="size-3.5" aria-hidden="true" />
      {label}
    </Button>
  );
}
