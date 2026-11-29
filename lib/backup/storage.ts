// Module 14.6 - abstracted backup object storage. The S3-compatible adapter (S3 / Cloudflare R2 / B2) uses its OWN
// BACKUP_S3_* credentials, never shared with the database or any other service. The local adapter is for tests/dev.
import { createHash, createHmac } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface StoredObject { key: string; size: number; lastModified: Date }
export interface BackupStorage {
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  list(prefix: string): Promise<StoredObject[]>;
  delete(key: string): Promise<void>;
}

export class MemoryBackupStorage implements BackupStorage {
  readonly objects = new Map<string, { body: Buffer; lastModified: Date }>();
  async put(key: string, body: Buffer) { this.objects.set(key, { body: Buffer.from(body), lastModified: new Date() }); }
  async get(key: string) {
    const o = this.objects.get(key);
    if (!o) throw new Error("backup object not found");
    return Buffer.from(o.body);
  }
  async list(prefix: string) { return [...this.objects].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, size: o.body.length, lastModified: o.lastModified })); }
  async delete(key: string) { this.objects.delete(key); }
}

export class LocalDirBackupStorage implements BackupStorage {
  constructor(private root: string) {}
  private p(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("invalid backup key");
    return full;
  }
  async put(key: string, body: Buffer) { await mkdir(path.dirname(this.p(key)), { recursive: true }); await writeFile(this.p(key), body); }
  async get(key: string) { return readFile(this.p(key)); }
  async list(prefix: string): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    const walk = async (dir: string) => {
      for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) await walk(f);
        else { const s = await stat(f); out.push({ key: path.relative(this.root, f).split(path.sep).join("/"), size: s.size, lastModified: s.mtime }); }
      }
    };
    await walk(path.resolve(this.root));
    return out.filter((o) => o.key.startsWith(prefix));
  }
  async delete(key: string) { await rm(this.p(key), { force: true }); }
}

export interface S3Config { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string }

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const hmac = (k: string | Buffer, d: string) => createHmac("sha256", k).update(d).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** Minimal SigV4 path-style S3 client (no SDK dependency). Error messages never include credentials or URLs. */
export class S3BackupStorage implements BackupStorage {
  constructor(private cfg: S3Config, private fetchImpl: typeof fetch = fetch) {}
  private async req(method: string, key: string, query: Record<string, string> = {}, body?: Buffer): Promise<Response> {
    const { endpoint, region, bucket, accessKeyId, secretAccessKey } = this.cfg;
    const host = new URL(endpoint).host;
    const canonicalUri = "/" + [bucket, ...key.split("/").filter(Boolean)].map(enc).join("/");
    const qs = Object.keys(query).sort().map((k) => `${enc(k)}=${enc(query[k])}`).join("&");
    const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const date = amz.slice(0, 8);
    const payloadHash = sha(body ?? "");
    const headers = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amz}\n`;
    const signed = "host;x-amz-content-sha256;x-amz-date";
    const canonical = [method, canonicalUri, qs, headers, signed, payloadHash].join("\n");
    const scope = `${date}/${region}/s3/aws4_request`;
    const sts = ["AWS4-HMAC-SHA256", amz, scope, sha(canonical)].join("\n");
    const kSig = hmac(hmac(hmac(hmac("AWS4" + secretAccessKey, date), region), "s3"), "aws4_request");
    const signature = createHmac("sha256", kSig).update(sts).digest("hex");
    const res = await this.fetchImpl(`${endpoint.replace(/\/$/, "")}${canonicalUri}${qs ? "?" + qs : ""}`, {
      method,
      headers: { "x-amz-date": amz, "x-amz-content-sha256": payloadHash, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}` },
      body: body ? new Uint8Array(body) : undefined,
    });
    if (!res.ok) throw new Error(`backup storage ${method} failed with HTTP ${res.status}`);
    return res;
  }
  async put(key: string, body: Buffer) { await this.req("PUT", key, {}, body); }
  async get(key: string) { return Buffer.from(await (await this.req("GET", key)).arrayBuffer()); }
  async delete(key: string) { await this.req("DELETE", key); }
  async list(prefix: string): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    let token: string | undefined;
    do {
      const xml = await (await this.req("GET", "", { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) })).text();
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const g = (t: string) => new RegExp(`<${t}>([^<]*)</${t}>`).exec(m[1])?.[1] ?? "";
        out.push({ key: g("Key"), size: Number(g("Size")), lastModified: new Date(g("LastModified")) });
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? /<NextContinuationToken>([^<]*)</.exec(xml)?.[1] : undefined;
    } while (token);
    return out;
  }
}

/** Builds the real adapter from BACKUP_S3_* env, or null when unconfigured (the run then records a clear failure). */
export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): BackupStorage | null {
  const { BACKUP_S3_ENDPOINT: endpoint, BACKUP_S3_BUCKET: bucket, BACKUP_S3_ACCESS_KEY_ID: accessKeyId, BACKUP_S3_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return new S3BackupStorage({ endpoint, bucket, accessKeyId, secretAccessKey, region: env.BACKUP_S3_REGION || "auto" });
}
