// D3 task 3: live contact-form 429 + header-spoof bypass attempts. Uses its own unique XFF so the shared bucket is untouched.
const BASE = process.env.D3_MARKETING ?? "http://localhost:3300";
const tag = Math.floor(Math.random() * 200) + 20;
const body = JSON.stringify({ name: "D3 Test", email: "d3@example.test", message: "This is a rate limit probe message.", turnstileToken: "x" });
const post = async (h) => { const r = await fetch(BASE + "/api/contact", { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...h }, body }); const t = await r.text(); return { s: r.status, ra: r.headers.get("retry-after"), t: t.slice(0, 90) }; };
const out = (n, v) => console.log(n, "|", JSON.stringify(v));
const ip = `198.51.100.${tag}`;
const seq = []; for (let i = 0; i < 8; i++) seq.push((await post({ "x-forwarded-for": ip })).s);
out("A same XFF x8 statuses", seq);
const l = await post({ "x-forwarded-for": ip }); out("A 429 body", l);
out("B other unique XFF still allowed (not 429)", (await post({ "x-forwarded-for": `198.51.101.${tag}` })).s);
// bypass attempts against the exhausted bucket
out("C XFF 'ip, other' (first entry same)", (await post({ "x-forwarded-for": `${ip}, 9.9.9.9` })).s);
out("D XFF 'other, ip' (attacker-prefixed)", (await post({ "x-forwarded-for": `203.0.113.${tag}, ${ip}` })).s);
out("E x-real-ip other", (await post({ "x-forwarded-for": ip, "x-real-ip": `203.0.114.${tag}` })).s);
out("F ::ffff: mapped form", (await post({ "x-forwarded-for": `::ffff:${ip}` })).s);
out("G trailing space/case variants", [(await post({ "x-forwarded-for": ` ${ip} ` })).s, (await post({ "X-Forwarded-For": ip })).s]);
out("H leading-zero form", (await post({ "x-forwarded-for": ip.replace(/\.(\d+)$/, ".0$1") })).s);
out("I x-vercel-forwarded-for / cf-connecting-ip / forwarded / true-client-ip spoof", [(await post({ "x-forwarded-for": ip, "x-vercel-forwarded-for": "1.2.3.4" })).s, (await post({ "x-forwarded-for": ip, "cf-connecting-ip": "1.2.3.5" })).s, (await post({ "x-forwarded-for": ip, forwarded: "for=1.2.3.6" })).s, (await post({ "x-forwarded-for": ip, "true-client-ip": "1.2.3.7" })).s]);
// IPv6 same /64 rotation
out("J ipv6 rotation within one /64 (5 requests, distinct addrs)", await Promise.all([1,2,3,4,5,6,7].map((i) => post({ "x-forwarded-for": `2001:db8:${tag}::${i}` }).then((r) => r.s))));
// storefront contact-messages (tenant bucket) on throwaway tenant d3a
const TB = "http://d3a.localhost:3300"; const tip = `198.51.102.${tag}`;
const tp = async (h) => { const r = await fetch(TB + "/api/storefront/contact-messages", { method: "POST", headers: { "content-type": "application/json", origin: TB, ...h }, body: JSON.stringify({ name: "T", email: "t@example.test", message: "probe message for rate limit test", turnstileToken: "x" }) }); return r.status; };
const ts = []; for (let i = 0; i < 8; i++) ts.push(await tp({ "x-forwarded-for": tip }));
out("K storefront contact-messages x8 same XFF", ts);
out("L storefront bypass via x-real-ip", await tp({ "x-forwarded-for": tip, "x-real-ip": `203.0.115.${tag}` }));
