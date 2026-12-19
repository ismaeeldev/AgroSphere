// Platform batch 3 (AI pages, field officers, support, plan-locked previews): source-level regression guards plus pure logic.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const t = (n: string, f: () => void) => { f(); console.log("ok ", n); };

t("AI list pages do not repeat the topbar breadcrumb trail", () => {
  for (const f of ["app/(dashboard)/dashboard/ai/chat-logs/page.tsx", "app/(dashboard)/dashboard/ai/documents/page.tsx", "components/dashboard/ai/ChatSettingsClient.tsx", "components/dashboard/support-inbox/SupportInboxClient.tsx"]) {
    const s = read(f);
    // locked-preview branches pass a 2-crumb trail (suppressed by PageHeader); the live page must not pass "AI" crumbs
    assert.doesNotMatch(s, /label: "AI" \}/, f);
  }
  assert.match(read("components/dashboard/diagnosis/DiagnosisLogClient.tsx"), /backHref="\/dashboard\/ai\/diagnosis"/);
  assert.match(read("components/dashboard/diagnosis/DiagnosisRulesClient.tsx"), /backHref="\/dashboard\/ai\/diagnosis"/);
  assert.match(read("app/(dashboard)/dashboard/support/[id]/page.tsx"), /backHref="\/dashboard\/support"/);
});

t("AI and agents list pages fill the content width (no per-page max-w that mismatches the shell)", () => {
  for (const f of ["components/dashboard/diagnosis/DiagnosisLogClient.tsx", "components/dashboard/diagnosis/DiagnosisRulesClient.tsx", "app/(dashboard)/dashboard/ai/chat-logs/page.tsx", "app/(dashboard)/dashboard/ai/documents/page.tsx"]) {
    assert.doesNotMatch(read(f), /className="flex min-w-0 max-w-\w+ flex-col/, f);
  }
});

t("agents list uses PageHeader + the shared row menu (no bespoke dropdown, no dead context)", () => {
  const s = read("components/dashboard/agents/AgentsListClient.tsx");
  assert.match(s, /<PageHeader/);
  assert.match(s, /rowActions=\{rowActions\}/);
  assert.doesNotMatch(s, /DropdownMenu/);
  assert.match(s, /destructive: a\.isActive/); // deactivate is the destructive entry, after a separator
});

t("agent forms use the shared Field kit and focus the first invalid field", () => {
  for (const f of ["components/dashboard/agents/ListingFields.tsx", "components/dashboard/agents/AddOfficerDialog.tsx", "components/dashboard/agents/CorrectionFlagDialog.tsx"]) {
    assert.match(read(f), /from "@\/components\/dashboard\/ui\/Field"/, f);
  }
  const add = read("components/dashboard/agents/AddOfficerDialog.tsx");
  assert.match(add, /useFocusFirstInvalid/);
  assert.match(add, /CheckboxField/); // consent row is a 44px kit row
  assert.match(read("components/dashboard/agents/ListingFields.tsx"), /RadioGroup/); // availability is a native radiogroup
});

t("support forms and chatbot settings use Field; the ticket reply textarea is labelled via Field", () => {
  for (const f of ["components/dashboard/support/SupportClient.tsx", "components/dashboard/support/TicketDetailClient.tsx", "components/dashboard/ai/ChatSettingsClient.tsx"]) {
    assert.match(read(f), /from "@\/components\/dashboard\/ui\/Field"/, f);
  }
  assert.doesNotMatch(read("components/dashboard/support/TicketDetailClient.tsx"), /htmlFor="tk-reply"/);
});

t("documents upload goes through the FileDrop kit and can be cancelled", () => {
  const s = read("components/dashboard/ai/DocumentsClient.tsx");
  assert.match(s, /<FileDrop/);
  assert.match(s, /xhrRef\.current\?\.abort\(\)/);
  assert.match(s, /xhr\.onabort/);
  assert.doesNotMatch(s, /dragOver/);
});

t("chat logs list is a responsive grid (card below md), not a horizontally scrolling table", () => {
  const s = read("components/dashboard/ai/ChatLogsClient.tsx");
  assert.doesNotMatch(s, /overflow-x-auto/);
  assert.doesNotMatch(s, /<Table\b/);
  assert.match(s, /aria-expanded=\{isOpen\}/);
  assert.match(s, /aria-controls=\{`thread-\$\{r\.sessionId\}`\}/);
  assert.match(s, /<ol tabIndex=\{0\}/); // scrollable thread is keyboard reachable
});

t("diagnosis rule mapping select can shrink inside the mobile card", () => {
  assert.match(read("components/dashboard/diagnosis/DiagnosisRulesClient.tsx"), /w-full md:min-h-8 md:min-w-48 md:w-72/);
});

t("PlanLockedPreview keeps the EmptyState contract and adds a plan pill, h2 title and 44px CTA", () => {
  const s = read("components/dashboard/PlanLockedPreview.tsx");
  assert.match(s, /border-0 bg-transparent/);
  assert.match(s, /titleAs="h2"/);
  assert.match(s, /\{planLabel\} plan/);
  assert.match(s, /min-h-11/);
  assert.doesNotMatch(s, /border-dashed/);
});
