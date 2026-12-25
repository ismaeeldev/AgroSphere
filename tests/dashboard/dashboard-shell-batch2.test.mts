import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildDashboardCrumbs, NOT_FOUND_CRUMB } from "../../components/dashboard/layout/DashboardBreadcrumb";
import { checklistProgress, type ChecklistItem } from "../../components/shared/OnboardingChecklist";
import { EmptyIllustration } from "../../components/shared/EmptyIllustration";
import { undoToastOptions, UNDO_TOAST_DURATION } from "../../lib/toasts";

const t = (n: string, f: () => void) => { f(); console.log("ok ", n); };

t("gallery route crumb is labelled, not 'Page not found'", () => {
  const c = buildDashboardCrumbs("/dashboard/_gallery", []);
  assert.deepEqual(c.map((x) => x.label), ["Dashboard", "UI gallery"]);
  assert.notEqual(c[1].label, NOT_FOUND_CRUMB);
});
t("unknown route still gets the neutral crumb and never echoes the segment", () => {
  const c = buildDashboardCrumbs("/dashboard/<script>x", []);
  assert.equal(c[1].label, NOT_FOUND_CRUMB);
});
t("checklist progress", () => {
  const items: ChecklistItem[] = [{ key: "a", label: "A", done: true }, { key: "b", label: "B", done: false }, { key: "c", label: "C", done: false }];
  const p = checklistProgress(items);
  assert.equal(p.done, 1); assert.equal(p.total, 3); assert.equal(p.percent, 33); assert.equal(p.next?.key, "b");
  assert.equal(checklistProgress([]).percent, 0);
  assert.equal(checklistProgress([{ key: "a", label: "A", done: true }]).next, null);
});
t("illustrations render decorative svg for each kind", () => {
  for (const k of ["stack", "search", "chart"] as const) {
    const html = renderToStaticMarkup(createElement(EmptyIllustration, { kind: k }));
    assert.ok(html.includes('aria-hidden="true"') && html.includes(`data-illustration="${k}"`));
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(html), "no hex colours");
  }
});
t("undo toast options carry an Undo action and a longer duration", () => {
  let hit = 0;
  const o = undoToastOptions(() => { hit++; });
  assert.equal(o.action.label, "Undo"); assert.ok(o.duration === UNDO_TOAST_DURATION && o.duration > 4000);
  o.action.onClick(); assert.equal(hit, 1);
});
