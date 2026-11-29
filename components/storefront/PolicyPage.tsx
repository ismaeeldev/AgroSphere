import type { ReactNode } from "react";
import { Container } from "@/components/shared/Container";
import { PageBanner } from "@/components/storefront/layout/PageBanner";

// SF-C: shared body of /policies/privacy and /policies/terms. The tenant's own text is shown verbatim (plain text, whitespace kept, no HTML);
// without it the page says so plainly and points at the platform's policy, so there is never a blank or invented legal page.
export function PolicyPage({ eyebrow, title, storeName, text, platformUrl, platformLabel, extra }: { eyebrow: string; title: string; storeName: string; text: string | null; platformUrl: string; platformLabel: string; extra?: ReactNode }) {
  return (
    <div className="min-h-svh pb-20 pt-28">
      <PageBanner eyebrow={eyebrow} title={title} intro={`How ${storeName} handles this.`} />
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
    </div>
  );
}
