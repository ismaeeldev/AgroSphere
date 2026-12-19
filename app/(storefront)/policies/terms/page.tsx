import type { Metadata } from "next";
import { PolicyPage } from "@/components/storefront/PolicyPage";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getPageCopy } from "@/lib/storefront/page-copy";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { getStorePolicies } from "@/lib/store-policies/server";

export const metadata: Metadata = { title: "Terms of sale" };
const ROOT_DOMAIN = process.env.ROOT_DOMAIN ?? "localhost:3000";
const PLATFORM = `${process.env.NODE_ENV === "production" ? "https" : "http"}://${ROOT_DOMAIN}`;

export default async function TermsPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const [policies, chrome] = await Promise.all([getStorePolicies(resolved.tenant.tenantId), getStorefrontChromeData(resolved.tenant.tenantId)]);
  const [copy, editMode] = await Promise.all([getPageCopy("policy-terms"), isEditModeFor(resolved.tenant.tenantId)]); // 17.10 10.3e: editMode is false for every visitor
  return (
    <PolicyPage
      cms={{ pageKey: "policy-terms", copy: copy["page-header"], edit: editMode ? buildSectionEdit("policy-terms", "page-header") : undefined, editMode, tenantId: resolved.tenant.tenantId }}
      eyebrow="Policies"
      title="Terms of sale"
      storeName={chrome.tenantName || "This store"}
      text={policies.termsPolicy}
      platformUrl={`${PLATFORM}/terms`}
      platformLabel="AgroSphere terms of service"
    />
  );
}
