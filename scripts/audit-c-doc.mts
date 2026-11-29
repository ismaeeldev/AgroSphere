import { req, login } from "./audit-c-lib.mts";
const S = "aucc1"; const c = (await login(S, "demo@agrosphere.com"))!;
console.log("AgriShield price:", (await req(S, "GET", "/api/dashboard/products/dm_aucc1_bprd_agr-ins-001", { cookie: c })).json.product?.price);
const text = "Maize fall armyworm control guide. Scout fields weekly. Apply the recommended insecticide at early whorl stage in the evening. Rotate modes of action to avoid resistance. Wear protective equipment and observe the pre-harvest interval stated on the label. ".repeat(6);
const stream = `BT /F1 10 Tf 40 760 Td (${text}) Tj ET`;
const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
let pdf = "%PDF-1.4\n"; const off: number[] = [];
objs.forEach((o, i) => { off.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const x = pdf.length; pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
const b = "----audc" + Date.now();
const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="armyworm-guide.pdf"\r\nContent-Type: application/pdf\r\n\r\n`), Buffer.from(pdf, "latin1"), Buffer.from(`\r\n--${b}--\r\n`)]);
let r = await req(S, "POST", "/api/dashboard/ai/documents", { cookie: c, raw: body.toString("latin1"), ctype: `multipart/form-data; boundary=${b}` });
console.log("upload", r.status, r.text.slice(0, 200));
const id = r.json?.id ?? r.json?.document?.id; if (!id) process.exit(0);
for (let i = 0; i < 25; i++) { await new Promise((z) => setTimeout(z, 6000)); const l = (await req(S, "GET", "/api/dashboard/ai/documents", { cookie: c })).json; const d = (l.documents ?? l.items ?? []).find((x: any) => x.id === id); console.log("poll", d?.status, d?.pagesDone, d?.failureCode ?? d?.error ?? ""); if (d && !["processing", "queued"].includes(d.status)) { if (d.status === "failed") { const rr = await req(S, "POST", `/api/dashboard/ai/documents/${id}/retry`, { cookie: c, body: {} }); console.log("retry", rr.status, rr.text.slice(0, 100)); } break; } }
// quota: upload extra files until blocked? just oversize check
const big = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="big.pdf"\r\nContent-Type: application/pdf\r\n\r\n`), Buffer.alloc(51 * 1024 * 1024, 65), Buffer.from(`\r\n--${b}--\r\n`)]);
r = await req(S, "POST", "/api/dashboard/ai/documents", { cookie: c, raw: big.toString("latin1"), ctype: `multipart/form-data; boundary=${b}` }); console.log("oversize 51MB on business (50MB cap)", r.status, r.text.slice(0, 120));
const a = (await req(S, "GET", "/api/dashboard/audit?limit=15", { cookie: c })).json; console.log("AUDIT:", (a.rows ?? a.entries ?? a.items ?? []).map((x: any) => x.action).join(","));
