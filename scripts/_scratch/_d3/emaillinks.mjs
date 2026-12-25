// D3: every email link path (from lib/*), on a tenant domain / marketing / admin host, with dummy tokens: must not 404/500.
const T = "http://d3a.localhost:3300", M = "http://localhost:3300", A = "http://admin.localhost:3300";
const rows = [
  ["cart-recovery /cart", T, "/cart"], ["verify email /verify-email/confirm?token", T, "/verify-email/confirm?token=x"], ["verify-email dup mail /login", T, "/login"], ["/forgot-password", T, "/forgot-password"],
  ["password reset /reset-password?token", T, "/reset-password?token=x"], ["newsletter confirm", T, "/newsletter/confirm?token=x"], ["newsletter unsubscribe", T, "/newsletter/unsubscribe?token=x"],
  ["stock-watch cancel (GET api, 400 expected)", T, "/api/storefront/stock-watch/cancel?token=x", [400]], ["back-in-stock product link", T, "/products/not-a-real-id", [404]],
  ["tenant applicant: dashboard login", T, "/dashboard/login"], ["tenant applicant: /dashboard/billing (login redirect)", T, "/dashboard/billing", [200, 307, 308]], ["tenant applicant: reset-password", T, "/reset-password?token=x"],
  ["dashboard accept-invite", T, "/dashboard/accept-invite?token=x"], ["application status /get-started/status?token", M, "/get-started/status?token=x"],
  ["platform staff invite /super-admin/accept-invite", A, "/super-admin/accept-invite?token=x"], ["platform review link /super-admin/tenants/x (login redirect)", A, "/super-admin/tenants/x", [200, 307, 308]],
  ["observability link (login redirect)", A, "/super-admin/observability", [200, 307, 308]],
];
for (const [n, base, p, okS] of rows) {
  const r = await fetch(base + p, { redirect: "manual", headers: { "x-forwarded-for": "10.88." + Math.floor(Math.random() * 250) + ".1" } });
  const ok = okS ? okS.includes(r.status) : r.status < 400;
  console.log(ok ? "PASS" : "FAIL", n, "|", r.status, r.headers.get("location") ?? "");
}
