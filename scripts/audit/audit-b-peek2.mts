const { Client } = await import("./audit-b-lib.mts");
const c = new Client("cmrc3");
console.log("login", await c.login("auditb1@example.test", "AgroDemo2026!"));
for (const path of ["/cart", "/checkout"]) {
  const r = await c.req("GET", path);
  console.log(path, r.status, r.headers.get("location"), /not accepting online payments/.test(r.text) ? "NOT-READY-NOTICE" : "ready-ish", r.text.length);
}
