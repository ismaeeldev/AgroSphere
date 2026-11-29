/** Dashboard colour-scheme preference. A cookie (not localStorage) so the server and the pre-paint script agree. UI preference only. */
export const DASH_THEME_COOKIE = "dash-theme";
export type DashTheme = "light" | "dark" | "system";
export const DASH_THEMES: readonly DashTheme[] = ["light", "dark", "system"];
export const parseDashTheme = (v: string | undefined | null): DashTheme => (v === "light" || v === "dark" ? v : "system");

/** Inline pre-paint script (rendered with the CSP nonce): sets class `dark` on <html> before first paint. Mirrors applyDashTheme. */
export const DASH_THEME_SCRIPT = `try{var m=document.cookie.match(/(?:^|; )${DASH_THEME_COOKIE}=([^;]*)/),p=m?decodeURIComponent(m[1]):"system",d=p==="dark"||(p!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.setAttribute("data-dash-theme",p)}catch(e){}`;
