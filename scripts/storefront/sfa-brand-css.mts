const { buildThemeOverrideCss, resolveStorefrontTheme } = await import("../../lib/storefront/tenant-theme");
const sets: Record<string, [string, string, string]> = { light: ["#F5E663", "#FFF3B0", "#FFE9A8"], dark: ["#0B1F14", "#14301F", "#E0B13A"], saturated: ["#FF1493", "#00E5FF", "#FFD400"] };
const out: Record<string, string> = {};
for (const [k, [p, s, a]] of Object.entries(sets)) out[k] = buildThemeOverrideCss(resolveStorefrontTheme({ primaryColor: p, secondaryColor: s, accentColor: a, fontFamily: "geist-sans" }), null) ?? "";
(await import("node:fs")).writeFileSync("scripts/storefront/.sfa-brand-css.json", JSON.stringify(out));
console.log(Object.keys(out));
