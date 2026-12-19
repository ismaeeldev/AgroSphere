"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/lib/editor/strings";
import { toast } from "@/lib/toast";

// Module 17.2: "Report a problem". The diagnostic is non-sensitive on purpose: build, page, device, window size, time and a random reference id.
// No tenant id, no user id, no content, no tokens (17.0 section 5.2). Copying is the only side effect; support gets it through the existing ticket page.
export function ReportProblemDialog({ open, onOpenChange, buildId, pageKey, device }: { open: boolean; onOpenChange: (o: boolean) => void; buildId: string; pageKey: string; device: string }) {
  // A fresh reference and time every time the dialog opens (bug hunt 1, U-05): the old one-time stamp dated every report from when the editor loaded.
  const [stamp, setStamp] = useState({ at: "", ref: "" });
  useEffect(() => {
    if (open) setStamp({ at: new Date().toISOString(), ref: Math.random().toString(36).slice(2, 10) }); // eslint-disable-line react-hooks/set-state-in-effect -- stamp is generated on open, not during render
  }, [open]);
  const details = useMemo(
    () => (open ? [`Reference: ${stamp.ref}`, `Time: ${stamp.at}`, `Build: ${buildId}`, `Page: ${pageKey}`, `Device: ${device}`, `Window: ${window.innerWidth}x${window.innerHeight}`, `Browser: ${navigator.userAgent}`].join("\n") : ""),
    [open, stamp, buildId, pageKey, device]
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("shell.report.title")}</DialogTitle>
          <DialogDescription>{t("shell.report.body")}</DialogDescription>
        </DialogHeader>
        <pre className="max-h-48 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap break-all" data-testid="report-details">{details}</pre>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              navigator.clipboard?.writeText(details).then(() => toast.success(t("shell.report.copied"))).catch(() => toast.error(t("shell.report.copyFailed")));
              if (!navigator.clipboard) toast.error(t("shell.report.copyFailed"));
            }}
          >
            {t("shell.report.copy")}
          </Button>
          <Button nativeButton={false} render={<Link href="/dashboard/support?subject=Live%20editor%20problem" />}>
            {t("shell.report.support")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
