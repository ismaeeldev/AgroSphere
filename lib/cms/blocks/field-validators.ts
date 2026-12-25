// 17.12: pure validators for the new blocks' special fields (video URL, email, phone) + the SERVER-built video embed URL. Client-safe, no imports.
// The client's video URL is only ever parsed for a provider + id; the iframe URL is rebuilt here from a fixed template (never the input).
export type VideoRef = { provider: "youtube" | "vimeo"; id: string };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{6,12}$/;
const YT_HOSTS = new Set(["www.youtube.com", "youtube.com", "m.youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"]);

export function parseVideoUrl(input: unknown): VideoRef | null {
  if (typeof input !== "string") return null;
  const v = input.trim();
  if (v.length === 0 || v.length > 200 || !/^[\x21-\x7e]+$/.test(v)) return null; // printable ASCII only: no spaces, controls, bidi
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username !== "" || u.password !== "" || u.port !== "") return null;
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return seg.length === 1 && YT_ID.test(seg[0]) ? { provider: "youtube", id: seg[0] } : null;
  if (YT_HOSTS.has(host)) {
    if (seg.length === 1 && seg[0] === "watch") {
      const id = u.searchParams.get("v") ?? "";
      return YT_ID.test(id) ? { provider: "youtube", id } : null;
    }
    if (seg.length === 2 && (seg[0] === "embed" || seg[0] === "shorts") && YT_ID.test(seg[1])) return { provider: "youtube", id: seg[1] };
    return null;
  }
  if (host === "vimeo.com" || host === "www.vimeo.com") return seg.length === 1 && VIMEO_ID.test(seg[0]) ? { provider: "vimeo", id: seg[0] } : null;
  if (host === "player.vimeo.com") return seg.length === 2 && seg[0] === "video" && VIMEO_ID.test(seg[1]) ? { provider: "vimeo", id: seg[1] } : null;
  return null;
}

/** The ONLY iframe sources the storefront ever emits (privacy-enhanced hosts). */
export function videoEmbedUrl(ref: VideoRef): string {
  return ref.provider === "youtube" ? `https://www.youtube-nocookie.com/embed/${ref.id}?rel=0` : `https://player.vimeo.com/video/${ref.id}?dnt=1`;
}
export function videoWatchUrl(ref: VideoRef): string {
  return ref.provider === "youtube" ? `https://www.youtube.com/watch?v=${ref.id}` : `https://vimeo.com/${ref.id}`;
}

export const isValidEmail = (v: string): boolean => v.length <= 120 && /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/.test(v);
/** Digits with optional leading +, spaces, dashes, parentheses; 6-20 digits. */
export const isValidPhone = (v: string): boolean => /^\+?[0-9 ()-]{6,30}$/.test(v) && v.replace(/\D/g, "").length >= 6 && v.replace(/\D/g, "").length <= 20;
export const phoneHref = (v: string): string => `tel:${v.replace(/[^\d+]/g, "")}`;

export type SpecialValidate = "video" | "email" | "phone";
/** Empty values are always allowed (field optional); non-empty must pass. */
export function isValidSpecial(kind: SpecialValidate, v: string): boolean {
  if (v === "") return true;
  return kind === "video" ? parseVideoUrl(v) !== null : kind === "email" ? isValidEmail(v) : isValidPhone(v);
}
