import type { ReactNode } from "react";
import { Container } from "@/components/shared/Container";
import { CmsPageBanner } from "@/components/storefront/layout/CmsPageBanner";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import type { SectionEdit } from "@/lib/cms/edit-lookup";
import type { SectionCopy } from "@/lib/storefront/page-copy";

// 17.10 10.3e: `cms` (privacy / terms pages) makes ONLY the banner title/intro owner-editable and adds the above/below slots; the legal text, the platform-default
// notice and `extra` (the cookie statement) stay inside the locked "legal-text" region and are never CMS-driven. Without a CMS row the HTML is unchanged.
// SF-C: shared body of /policies/privacy and /policies/terms. The tenant's own text is shown verbatim (plain text, whitespace kept, no HTML);
// without it the page says so plainly and points at the platform's policy, so there is never a blank or invented legal page.
export function PolicyPage({ eyebrow, title, storeName, text, platformUrl, platformLabel, extra, cms }: { cms?: { pageKey: "policy-privacy" | "policy-terms"; copy?: SectionCopy; edit?: SectionEdit; editMode: boolean; tenantId: string }; eyebrow: string; title: string; storeName: string; text: string | null; platformUrl: string; platformLabel: string; extra?: ReactNode }) {
  return (
    <div className="min-h-svh pb-20 pt-28">
      <CmsPageBanner copy={cms?.copy} edit={cms?.edit} tenantId={cms?.tenantId} eyebrow={eyebrow} defaultTitle={title} defaultIntro={`How ${storeName} handles this.`} />
      <TemplateShell pageKey={cms?.pageKey ?? "policy-terms"} tenantId={cms?.tenantId} editMode={cms?.editMode ?? false} regionId="legal-text" regionLabel="Platform legal text when the tenant has none">
      <Container>
        <div className="mx-auto max-w-3xl space-y-6">
          {text ? (
            <section className="rounded-3xl border bg-card p-5 shadow-lg shadow-primary/5 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-7">
              <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{text}</p>
            </section>
          ) : (
            <section className="rounded-3xl border bg-card p-5 text-sm leading-relaxed shadow-lg shadow-primary/5 animate-in fade-in-0 slide-in-from-bottom-3 duration-500 [animation-fill-mode:backwards] motion-reduce:animate-none sm:p-7">
              <p className="text-muted-foreground">
                {storeName} has not published its own text for this page yet. Until it does, the platform default applies:{" "}
                <a href={platformUrl} className="font-semibold text-primary-ink underline underline-offset-4">{platformLabel}</a>. This is the platform&apos;s standard text, not a statement written by the store.
              </p>
            </section>
          )}
          {extra}
        </div>
      </Container>
      </TemplateShell>
    </div>
  );
}
