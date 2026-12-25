"use client";

import { useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { t } from "@/lib/editor/strings";
import { sectionLabel } from "@/lib/editor/selection-labels";
import type { PageKey } from "@/lib/cms/shared";
import { ALIGN_TOKENS, BUTTON_VARIANTS, MOBILE_ORDERS, SPACING_TOKENS, WIDTH_TOKENS } from "@/lib/cms/style-schema";
import { MOBILE_ORDER_SECTIONS, errorForPath, hasDeviceOverride, resetDevice, responsivePath, setStyle, styleFieldErrors, styleOf, valueAt, type Device, type ResponsiveKey } from "@/lib/editor/style-panel";
import { useEditorStore } from "@/stores/editorStore";
import { ConfirmDialog, showUndoToast } from "../ui";
import { DEVICE_ICON, DEVICE_IDS, Group, OVERRIDE_IDS, Segmented, type SegLook } from "./controls";

// Module 17.8 Responsive controls: per-device visibility (hiding everywhere asks first, 17.16), restricted per-device overrides and the phone stacking order.
// Overrides only cover the schema's responsive keys (alignment, spacing, width, button look): fonts, colours, crops and copy never differ per device.

const DEVICES = ["desktop", "tablet", "mobile"] as const;

export function ResponsivePanel({ sectionKey }: { sectionKey: string }) {
  const doc = useEditorStore((s) => s.doc);
  const dispatch = useEditorStore((s) => s.dispatch);
  const readOnly = useEditorStore((s) => s.readOnly);
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const [confirmHide, setConfirmHide] = useState(false);
  const style = styleOf(doc, sectionKey);
  const serverErrors = useEditorStore((s) => s.saveErrors);
  const fe = styleFieldErrors(serverErrors, sectionKey);
  const vis = doc.deviceVisibility?.[sectionKey] ?? { desktop: true, tablet: true, mobile: true };

  const toggle = (d: (typeof DEVICES)[number], visible: boolean) => {
    const ok = dispatch({ type: "set-device-visibility", key: sectionKey, device: d, visible });
    if (!ok && !visible) setConfirmHide(true); // would hide on every device: ask first
  };
  const hideEverywhere = () => {
    setConfirmHide(false);
    if (dispatch({ type: "set-hidden", key: sectionKey, hidden: true })) showUndoToast(t("resp.hideAll.toast"), () => { useEditorStore.getState().dispatch({ type: "set-hidden", key: sectionKey, hidden: false }); });
  };

  const seg = <T extends string>(device: Device, key: ResponsiveKey, label: string, options: readonly T[], look: SegLook = "text") => {
    const path = responsivePath(device, key);
    const own = valueAt(style, path) as T | undefined;
    return <Segmented<T> look={look} error={errorForPath(fe, path)} key={`${device}-${key}`} label={label} testId={`resp-${device}-${key}`} disabled={readOnly} options={options} dot={own !== undefined ? device : false} value={own} onChange={(v) => dispatch(setStyle(sectionKey, path, v))} />;
  };

  return (
    <div className="flex flex-col gap-3" data-testid="responsive-panel">
      <h2 className="font-heading text-sm">{t("resp.title")}</h2>
      <p className="text-xs text-muted-foreground">{t("resp.inherit")}</p>

      <Group title={t("resp.visible")}>
        <div className="grid grid-cols-3 gap-1.5">
          {DEVICES.map((d) => {
            const Icon = DEVICE_ICON[d];
            return (
              <label key={d} className="relative flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border bg-card p-1.5 text-[11px] text-muted-foreground has-checked:border-primary has-checked:bg-[var(--ed-accent-soft)] has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary has-disabled:opacity-50 max-md:min-h-16">
                <input type="checkbox" checked={vis[d]} disabled={readOnly} data-testid={`resp-visible-${d}`} onChange={(e) => toggle(d, e.target.checked)} className="peer absolute inset-0 size-full cursor-pointer opacity-0" />
                <Icon className="size-[18px]" aria-hidden="true" />
                <span>{t(DEVICE_IDS[d])}</span>
                <span aria-hidden="true" className="absolute end-1 top-1 hidden size-4 place-items-center rounded-full bg-primary text-primary-foreground peer-checked:grid"><Check className="size-3" /></span>
              </label>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground" data-testid="resp-summary">{t("resp.summary", { devices: DEVICES.filter((d) => vis[d]).map((d) => t(DEVICE_IDS[d]).toLowerCase()).join(", ") || "-" })}</p>
      </Group>

      {(["tablet", "mobile"] as const).map((d) => (
        <Group key={d} title={t(OVERRIDE_IDS[d])}>
          {seg(d, "text.align", t("style.text.align"), ALIGN_TOKENS, "align")}
          {seg(d, "spacing.top", t("style.spacing.top"), SPACING_TOKENS, "spacing")}
          {seg(d, "spacing.bottom", t("style.spacing.bottom"), SPACING_TOKENS, "spacing")}
          {seg(d, "width", t("style.width"), WIDTH_TOKENS, "width")}
          {seg(d, "button.variant", t("style.button.variant"), BUTTON_VARIANTS, "button")}
          <button type="button" disabled={readOnly || !hasDeviceOverride(style, d)} data-testid={`resp-reset-${d}`} onClick={() => dispatch(resetDevice(sectionKey, d))} className="inline-flex min-h-8 items-center gap-1.5 self-start rounded-md border bg-card px-3 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 max-md:min-h-11">
            <RotateCcw className="size-3.5" aria-hidden="true" />{t("resp.resetDevice")}
          </button>
        </Group>
      ))}

      {MOBILE_ORDER_SECTIONS.includes(sectionKey) ? (
        <Group title={t("resp.order")}>
          <div role="radiogroup" aria-label={t("resp.order")} className="flex gap-1">
            {MOBILE_ORDERS.map((o) => {
              const on = valueAt(style, ["mobileOrder"]) === o;
              return (
                <button key={o} type="button" role="radio" aria-checked={on} disabled={readOnly} data-value={o} onClick={() => dispatch(setStyle(sectionKey, ["mobileOrder"], on ? undefined : o))} className={`min-h-8 rounded-md border px-2.5 text-xs max-md:min-h-11 ${on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>
                  {o === "text-first" ? t("resp.order.text") : t("resp.order.image")}
                </button>
              );
            })}
          </div>
        </Group>
      ) : null}

      <ConfirmDialog open={confirmHide} onOpenChange={setConfirmHide} title={t("resp.hideAll.title")} description={`${sectionLabel(pageKey, sectionKey)}. ${t("resp.hideAll.body")}`} cancelLabel={t("resp.hideAll.cancel")} confirmLabel={t("resp.hideAll.confirm")} onConfirm={hideEverywhere} destructive />
    </div>
  );
}
