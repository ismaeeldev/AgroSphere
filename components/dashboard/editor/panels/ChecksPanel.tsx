"use client";

import { useMemo } from "react";
import { CheckCircle2, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { computeChecks, groupChecks, type CheckGroup, type CheckIssue } from "@/lib/editor/checks";
import { blockTypeOfKey } from "@/lib/editor/doc-map";
import { sectionLabel } from "@/lib/editor/selection-labels";
import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import { t, type StringId } from "@/lib/editor/strings";
import type { PageKey } from "@/lib/cms/shared";
import { useEditorStore } from "@/stores/editorStore";
import { usePageSeo } from "./usePageSeo";

// 17.16 section 5: the Checks tab. Advisory only. "Show me" selects the block (and the field) the suggestion is about.
const GROUPS: { id: CheckGroup; title: StringId }[] = [
  { id: "accessibility", title: "checks.group.accessibility" },
  { id: "seo", title: "checks.group.seo" },
  { id: "performance", title: "checks.group.performance" },
];

export function ChecksPanel() {
  const pageKey = useEditorStore((s) => s.pageKey) as PageKey;
  const doc = useEditorStore((s) => s.doc);
  const select = useEditorStore((s) => s.select);
  const { state } = usePageSeo(pageKey);
  const label = (key: string) => doc.blocks?.[key]?.label || getBlockDefinition(blockTypeOfKey(doc.blocks, key) ?? "")?.label || sectionLabel(pageKey, key);
  const issues = useMemo(() => computeChecks(pageKey, doc, { seo: state.status === "ready" ? state.seo : null, label }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- label closes over doc + pageKey, both listed
    [pageKey, doc, state]);
  const grouped = groupChecks(issues);
  const show = (i: CheckIssue) => { if (i.key) select(i.key, i.field && !i.field.startsWith("list:") ? i.field : null); };
  return (
    <div className="flex flex-col gap-4" data-testid="checks-panel">
      <h3 className="text-sm font-medium">{t("checks.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("checks.intro")}</p>
      {issues.length === 0 ? (
        <p className="flex items-center gap-2 text-sm" role="status" data-testid="checks-clear"><CheckCircle2 className="size-4 text-success" aria-hidden="true" />{t("checks.allGood")}</p>
      ) : (
        <p className="text-xs font-medium" role="status" data-testid="checks-count">{issues.length === 1 ? t("checks.count1") : t("checks.count", { n: issues.length })}</p>
      )}
      {GROUPS.map((g) => grouped[g.id].length ? (
        <section key={g.id} aria-labelledby={`checks-${g.id}`} className="flex flex-col gap-2">
          <h3 id={`checks-${g.id}`} className="text-sm font-medium">{t(g.title)}</h3>
          <ul className="flex flex-col gap-2">
            {grouped[g.id].map((i) => (
              <li key={i.id} className="flex flex-col gap-1.5 rounded-md border bg-card p-2.5 text-sm" data-testid="check-item" data-kind={i.kind}>
                <span>{t(i.messageId, i.vars)}</span>
                {i.key ? (
                  <Button variant="outline" size="sm" className="self-start gap-1.5 max-md:min-h-11" onClick={() => show(i)}>
                    <Eye className="size-3.5" aria-hidden="true" />{t("checks.showMe")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null)}
    </div>
  );
}
