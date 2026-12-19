import { getPageCopy, type PageCopy } from "@/lib/storefront/page-copy";
import { getPageConfigMap } from "@/lib/storefront/page-config";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { isSafeImageUrl } from "@/lib/cms/shared";
import { STORE_NAME_TOKEN } from "@/lib/storefront/home-content-defaults";

// SF3 (decision): the tenant-editable About page. Reads the About SectionContent rows through the same cached / preview-aware
// reader every non-home page uses (lib/storefront/page-copy.ts, tag `section-content:{tenantId}`). The page exists for a store only when
// (a) the tenant has not switched it off (PageConfig "about") and (b) the "story" section is PUBLISHED, so a store that never wrote
// an About page simply has no /about, no nav link and no sitemap entry (opt-in: no invented claims on every store).

// `src` = the item's index in the STORED list (blank items are filtered out of the display list); only the 17.3 edit-mode attributes read it.
export interface AboutContent {
  story: { title: string; intro: string; body: string; imageUrl: string | null; imageAlt: string | null };
  mission: { heading: string; line: string; body: string } | null;
  values: { heading: string; intro: string; items: { src: number; icon: string; title: string; description: string }[] } | null;
  team: { heading: string; intro: string; members: { src: number; photo: string | null; name: string; role: string; bio: string }[] } | null;
  trust: { heading: string; intro: string; badges: { src: number; icon: string; title: string; description: string }[] } | null;
  cta: { heading: string; line: string; buttonLabel: string } | null;
  /** 17.7 / 17.8: stored style + deviceVisibility per section key (only sections that have either set). */
  layout: Record<string, { style: unknown; deviceVisibility: unknown }>;
}

/** The starting copy the editor shows before the tenant has saved anything (never published automatically). */
export const ABOUT_EDITOR_DEFAULTS: Record<string, { headline: string; subheadline: string; body: string | null }> = {
  story: {
    headline: `About ${STORE_NAME_TOKEN}`,
    subheadline: "Who we are and why we do this.",
    body: "Tell farmers who you are: when the company started, where you work and what you care about.\n\nYou can use **bold**, *italic*, bullet lists and [links](https://example.com).",
  },
  mission: { headline: "Our mission", subheadline: "", body: "Describe in a few sentences what the company stands for." },
  values: {
    headline: "What you can expect from us",
    subheadline: "",
    body: JSON.stringify({
      items: [
        { icon: "ShieldCheck", title: "Genuine products", description: "Every product comes from a licensed supplier." },
        { icon: "Sprout", title: "Advice that fits your field", description: "Our team helps you choose the right product and dose." },
      ],
    }),
  },
  team: { headline: "Meet the team", subheadline: "", body: JSON.stringify({ members: [] }) },
  trust: { headline: "Licences and certifications", subheadline: "", body: JSON.stringify({ badges: [] }) },
  cta: { headline: "Questions? Talk to us", subheadline: "We are happy to help you choose.", body: JSON.stringify({ buttonLabel: "Contact us" }) },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const s = (v: unknown, max = 600): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function json(body: string | null): Obj {
  if (!body) return {};
  try {
    const j: unknown = JSON.parse(body);
    return isObj(j) ? j : {};
  } catch {
    return {};
  }
}
function list(body: Obj, key: string, max: number): Obj[] {
  const v = body[key];
  return Array.isArray(v) ? v.filter(isObj).slice(0, max) : [];
}
const img = (v: unknown): string | null => (typeof v === "string" && v !== "" && isSafeImageUrl(v) ? v : null);

/** Pure: copy rows -> render-ready About content, or null when there is no published "story". */
export function resolveAbout(copy: PageCopy, storeName: string): AboutContent | null {
  const st = copy.story;
  if (!st || !(st.headline || st.body)) return null;
  const n = (t: string | null | undefined, max = 600) => s(t ?? "", max).split(STORE_NAME_TOKEN).join(storeName);
  const out: AboutContent = {
    story: { title: n(st.headline, 200) || `About ${storeName}`, intro: n(st.subheadline), body: n(st.body, 4000), imageUrl: img(st.imageUrl), imageAlt: st.imageAlt ? s(st.imageAlt, 125) : null },
    mission: null,
    values: null,
    team: null,
    trust: null,
    cta: null,
    layout: Object.fromEntries(Object.entries(copy).filter(([, c]) => c.style != null || c.deviceVisibility != null).map(([k, c]) => [k, { style: c.style ?? null, deviceVisibility: c.deviceVisibility ?? null }])),
  };
  const m = copy.mission;
  if (m && (m.headline || m.body)) out.mission = { heading: n(m.headline, 200), line: n(m.subheadline), body: n(m.body, 4000) };
  const v = copy.values;
  if (v) {
    const items = list(json(v.body), "items", 6)
      .map((i, src) => ({ src, icon: s(i.icon, 40), title: n(s(i.title, 80)), description: n(s(i.description, 300), 300) }))
      .filter((i) => i.title);
    if (items.length > 0) out.values = { heading: n(v.headline, 200), intro: n(v.subheadline), items };
  }
  const t = copy.team;
  if (t) {
    const members = list(json(t.body), "members", 8)
      .map((i, src) => ({ src, photo: img(i.photo), name: n(s(i.name, 80)), role: n(s(i.role, 80)), bio: n(s(i.bio, 300), 300) }))
      .filter((i) => i.name);
    if (members.length > 0) out.team = { heading: n(t.headline, 200), intro: n(t.subheadline), members };
  }
  const tr = copy.trust;
  if (tr) {
    const badges = list(json(tr.body), "badges", 6)
      .map((i, src) => ({ src, icon: s(i.icon, 40), title: n(s(i.title, 80)), description: n(s(i.description, 200), 200) }))
      .filter((i) => i.title);
    if (badges.length > 0) out.trust = { heading: n(tr.headline, 200), intro: n(tr.subheadline), badges };
  }
  const c = copy.cta;
  if (c && c.headline) out.cta = { heading: n(c.headline, 200), line: n(c.subheadline), buttonLabel: n(s(json(c.body).buttonLabel, 40)) || "Contact us" };
  return out;
}

/** The About content for the current request's store; null when the page is off or has no published story. Never throws. */
export async function getAboutContent(storeName: string): Promise<AboutContent | null> {
  try {
    const resolved = await resolveStorefrontTenant();
    if (resolved.kind !== "active") return null;
    const cfg = (await getPageConfigMap(resolved.tenant.tenantId)).about;
    if (cfg?.isEnabled === false) return null;
    return resolveAbout(await getPageCopy("about"), storeName);
  } catch {
    return null;
  }
}

/** Cheap availability check for the nav / footer / sitemap (same cached reads). */
export async function isAboutAvailable(): Promise<boolean> {
  return (await getAboutContent("")) !== null;
}
