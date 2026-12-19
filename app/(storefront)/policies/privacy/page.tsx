import type { Metadata } from "next";
import { PolicyPage } from "@/components/storefront/PolicyPage";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getPageCopy } from "@/lib/storefront/page-copy";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { getStorePolicies } from "@/lib/store-policies/server";

export const metadata: Metadata = { title: "Privacy policy" };
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const PLATFORM = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${ROOT_DOMAIN}`;

// SF-C: the cookie note is a statement of fact about this storefront (audited: sign-in session, anonymous cart id, banner dismissal).
export default async function PrivacyPolicyPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const [policies, chrome] = await Promise.all([getStorePolicies(resolved.tenant.tenantId), getStorefrontChromeData(resolved.tenant.tenantId)]);
  const [copy, editMode] = await Promise.all([getPageCopy("policy-privacy"), isEditModeFor(resolved.tenant.tenantId)]); // 17.10 10.3e: editMode is false for every visitor
  return (
    <PolicyPage
      cms={{ pageKey: "policy-privacy", copy: copy["page-header"], edit: editMode ? buildSectionEdit("policy-privacy", "page-header") : undefined, editMode, tenantId: resolved.tenant.tenantId }}
      eyebrow="Policies"
      title="Privacy policy"
      storeName={chrome.tenantName || "This store"}
      text={policies.privacyPolicy}
      platformUrl={`${PLATFORM}/privacy`}
      platformLabel="AgroSphere privacy policy"
      extra={
        <section aria-labelledby="cookies-heading" className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <h2 id="cookies-heading" className="text-lg font-semibold">Cookies</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            This store only uses cookies it needs to work: your sign-in session, an anonymous identifier that keeps your cart
           , and a small flag that remembers you dismissed a reminder. It sets no advertising or tracking cookies, so there is no cookie consent banner.
          </p>
        </section>
      }
    />
  );
}
