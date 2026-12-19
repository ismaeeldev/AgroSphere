"use client";

import { useEffect, useMemo, useRef } from "react";
import { canvasLink, frameScrollY } from "@/lib/editor/canvas-link";
import { toBox } from "@/lib/editor/canvas-geometry";
import { fieldProblemsFromSaveErrors } from "@/lib/editor/inline-fields";
import { fieldLabel } from "@/lib/editor/selection-labels";
import type { PageKey } from "@/lib/cms/shared";
import { t } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";

// Module 17.4 (B2 gap 4): when the server rejects a field on save (saveErrors), the canvas outlines THAT field in red, in the editor overlay layer (never inside
// the storefront), and an aria-live message names it. The editor tells the canvas which fields to report (set-error-fields); the bridge answers with their
// rects (rects.errors) and the outlines are positioned imperatively from the same cached rects as every other overlay. The Inspector keeps showing the
// message next to the input (ContentPanel); this is the on-the-page half.
const SLOTS = 8;
const RESEND_GAP_MS = 1500;

export function ErrorOutlines({ send }: { send: (type: string, payload: unknown) => boolean }) {
  const errors = useEditorStore((s) => s.saveErrors);
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const problems = useMemo(() => fieldProblemsFromSaveErrors(errors), [errors]);
  const sig = problems.map((p) => `${p.sectionKey}.${p.field}`).join("|");
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const lastSent = useRef<string | null>(null);
  const lastResend = useRef(0);
  const problemsRef = useRef(problems);
  const sendRef = useRef(send);
  useEffect(() => { problemsRef.current = problems; sendRef.current = send; });

  // tell the canvas which fields to report whenever the set changes
  useEffect(() => {
    if (lastSent.current === null && sig === "") return;
    if (lastSent.current === sig) return;
    lastSent.current = sig;
    sendRef.current("set-error-fields", { fields: problemsRef.current.map((p) => ({ sectionKey: p.sectionKey, field: p.field })) });
  }, [sig]);

  // position the outlines from the cached rects (after every Canvas paint)
  useEffect(() => {
    const place = () => {
      const r = canvasLink.rects;
      const v = canvasLink.view;
      const list = r?.errors ?? [];
      // a reloaded canvas forgets the fields: ask again (at most once per 1.5 s) when we expect outlines and the rects carry none
      if (problemsRef.current.length > 0 && list.length === 0 && r && Date.now() - lastResend.current > RESEND_GAP_MS) {
        lastResend.current = Date.now();
        sendRef.current("set-error-fields", { fields: problemsRef.current.map((p) => ({ sectionKey: p.sectionKey, field: p.field })) });
      }
      const sy = frameScrollY();
      for (let i = 0; i < SLOTS; i++) {
        const el = els.current[i];
        if (!el) continue;
        const e = list[i];
        if (!e || v.boxW <= 0) { el.style.opacity = "0"; continue; }
        const b = toBox(e, sy, v.scale);
        el.style.transform = `translate(${(b.x - 3).toFixed(1)}px, ${(b.y - 3).toFixed(1)}px)`;
        el.style.width = `${(b.w + 6).toFixed(1)}px`;
        el.style.height = `${(b.h + 6).toFixed(1)}px`;
        el.style.opacity = "1";
      }
    };
    canvasLink.painters.add(place);
    place();
    return () => { canvasLink.painters.delete(place); };
  }, []);

  const first = problems[0];
  const label = first ? fieldLabel(pageKey, first.sectionKey, first.field) : "";
  return (
    <>
      <div aria-hidden="true" data-testid="error-outlines" className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: "calc(var(--ed-z-overlay) + 1)" }}>
        {Array.from({ length: SLOTS }, (_, i) => (
          <div key={i} ref={(el) => { els.current[i] = el; }} data-ov="error" className="absolute left-0 top-0 rounded-sm border-2 border-destructive opacity-0" style={{ boxShadow: "0 0 0 1px var(--background, #fff)" }} />
        ))}
      </div>
      <div role="alert" aria-live="assertive" data-testid="error-message" className={first ? "absolute inset-x-2 bottom-2 rounded-md border border-destructive bg-background px-3 py-1.5 text-xs font-medium text-destructive shadow-md" : "sr-only"} style={{ zIndex: "calc(var(--ed-z-overlay) + 2)" }}>
        {first ? t("err.fieldProblem", { field: label, message: first.message }) : ""}
      </div>
    </>
  );
}
