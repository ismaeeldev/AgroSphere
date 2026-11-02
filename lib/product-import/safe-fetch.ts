import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { NonRetryableAiError, RetryableAiError, TimeoutAiError, withRetry, withTimeout } from "@/lib/ai/resilience";
import { fetchFailure, RowFailure, type FetchTarget } from "./failures";
import { ipFamily, isPublicIp } from "./ip-guard";
import { sniffType, type SniffedType } from "./media";

// Module 12.1 - the ONLY way the import job downloads a tenant-supplied URL (SRS 3.14.1 SSRF
// mitigation). Order of defence, all BEFORE any byte is requested from the target host:
//   1. scheme must be http/https, no userinfo, port 80/443 only, no *.local/.internal/.localhost names;
//   2. the hostname is resolved HERE and EVERY returned address must be a public unicast address
//      (one private answer rejects the URL, so a mixed DNS answer cannot be used to smuggle one in);
//   3. the TCP connection is then made to that validated IP literal (Host header / TLS SNI keep the
//      original name), so there is no second DNS lookup an attacker could rebind;
//   4. every redirect target goes through steps 1-3 again, capped at maxRedirects hops;
//   5. declared Content-Type is checked before the body, the body is streamed with a hard byte cap
//      (connection destroyed at the cap), and the downloaded bytes must match an allowed MAGIC-BYTE type.
// The resolver and transport are injectable so tests can prove no request reaches a blocked host.

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export interface TransportRequest {
  url: URL;
  ip: ResolvedAddress;
  signal: AbortSignal;
}
export interface TransportResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  destroy: () => void;
}
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export const defaultResolver: Resolver = async (hostname) => {
  const out = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return out.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
};

export const nodeTransport: Transport = ({ url, ip, signal }) =>
  new Promise((resolve, reject) => {
    const isHttps = url.protocol === "https:";
    const hostIsIpLiteral = ipFamily(url.hostname.replace(/^\[|\]$/g, "")) !== null;
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        host: ip.address, // connect to the VALIDATED address, never re-resolve the name
        port: url.port ? Number(url.port) : isHttps ? 443 : 80,
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: {
          Host: url.host,
          "User-Agent": "AgroSphere-ProductImport/1.0",
          Accept: "image/*,application/pdf;q=0.9",
          "Accept-Encoding": "identity", // no compressed bodies: the byte cap counts real bytes
        },
        ...(isHttps && !hostIsIpLiteral ? { servername: url.hostname } : {}),
        agent: false,
        signal,
      },
      (res) =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: res,
          destroy: () => res.destroy(),
        }),
    );
    req.on("error", reject);
    req.end();
  });

export interface FetchOptions {
  target: FetchTarget;
  maxBytes: number;
  allowed: ReadonlySet<SniffedType>;
  timeoutMs: number;
  maxRedirects: number;
}
export interface FetchDeps {
  resolve?: Resolver;
  transport?: Transport;
  /** Called with the host just before a request is sent (tests assert blocked hosts never appear). */
  onRequest?: (url: URL, ip: ResolvedAddress) => void;
}
export interface FetchedFile {
  bytes: Buffer;
  type: SniffedType;
  finalUrl: string;
}

const BLOCKED_SUFFIXES = [".local", ".localhost", ".internal", ".lan", ".home", ".corp", ".intranet"];

function parseTarget(raw: string, target: FetchTarget): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw fetchFailure(target, "bad_url", raw.trim().slice(0, 80));
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw fetchFailure(target, "blocked");
  if (url.username || url.password) throw fetchFailure(target, "blocked");
  if (url.port && url.port !== "80" && url.port !== "443") throw fetchFailure(target, "blocked");
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!host) throw fetchFailure(target, "bad_url", raw.trim().slice(0, 80));
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) throw fetchFailure(target, "blocked");
  return url;
}

async function pickAddress(url: URL, target: FetchTarget, resolve: Resolver): Promise<ResolvedAddress> {
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  const literal = ipFamily(host);
  let addrs: ResolvedAddress[];
  if (literal) {
    addrs = [{ address: host, family: literal }];
  } else {
    try {
      addrs = await resolve(host);
    } catch {
      throw fetchFailure(target, "dns");
    }
  }
  if (!addrs.length) throw fetchFailure(target, "dns");
  // ANY non-public answer rejects the URL (no "pick the safe one" games with mixed DNS answers).
  if (addrs.some((a) => !isPublicIp(a.address))) throw fetchFailure(target, "blocked");
  return addrs.find((a) => a.family === 4) ?? addrs[0];
}

const header = (h: TransportResponse["headers"], name: string): string | undefined => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};

async function fetchOnce(rawUrl: string, opts: FetchOptions, deps: Required<Pick<FetchDeps, "resolve" | "transport">> & FetchDeps, signal: AbortSignal): Promise<FetchedFile> {
  let url = parseTarget(rawUrl, opts.target);
  for (let hop = 0; ; hop++) {
    const ip = await pickAddress(url, opts.target, deps.resolve);
    deps.onRequest?.(url, ip);
    let res: TransportResponse;
    try {
      res = await deps.transport({ url, ip, signal });
    } catch {
      throw signal.aborted ? fetchFailure(opts.target, "timeout") : fetchFailure(opts.target, "network");
    }
    try {
      if (res.status >= 300 && res.status < 400 && header(res.headers, "location")) {
        res.destroy();
        if (hop >= opts.maxRedirects) throw fetchFailure(opts.target, "redirects");
        try {
          url = new URL(header(res.headers, "location")!, url);
        } catch {
          throw fetchFailure(opts.target, "bad_url");
        }
        url = parseTarget(url.toString(), opts.target); // redirect target faces the same scheme/port/name rules
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        res.destroy();
        throw fetchFailure(opts.target, "http", String(res.status));
      }
      const declaredType = (header(res.headers, "content-type") ?? "").split(";")[0].trim().toLowerCase();
      const typeOk = declaredType === "" || declaredType.startsWith("image/") || declaredType === "application/pdf" || declaredType === "application/octet-stream" || declaredType === "binary/octet-stream";
      if (!typeOk) {
        res.destroy();
        throw fetchFailure(opts.target, "wrong_type");
      }
      const declaredLen = Number(header(res.headers, "content-length") ?? NaN);
      if (Number.isFinite(declaredLen) && declaredLen > opts.maxBytes) {
        res.destroy();
        throw fetchFailure(opts.target, "too_large", `${Math.round(opts.maxBytes / (1024 * 1024))} MB`);
      }
      const parts: Buffer[] = [];
      let total = 0;
      try {
        for await (const chunk of res.body) {
          total += chunk.byteLength;
          if (total > opts.maxBytes) {
            res.destroy();
            throw fetchFailure(opts.target, "too_large", `${Math.round(opts.maxBytes / (1024 * 1024))} MB`);
          }
          parts.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        }
      } catch (err) {
        if (err instanceof RowFailure) throw err;
        throw signal.aborted ? fetchFailure(opts.target, "timeout") : fetchFailure(opts.target, "network");
      }
      const bytes = Buffer.concat(parts);
      const type = sniffType(bytes);
      if (!type || !opts.allowed.has(type)) throw fetchFailure(opts.target, "wrong_type", opts.target === "label" ? "a picture or PDF" : "a picture");
      return { bytes, type, finalUrl: url.toString() };
    } finally {
      res.destroy();
    }
  }
}

/**
 * Downloads one public URL under every guard above, with a whole-operation timeout and one retry for
 * transient (timeout / connection) failures, via the shared resilience helpers. Always throws RowFailure.
 */
export async function fetchPublicFile(rawUrl: string, opts: FetchOptions, deps: FetchDeps = {}): Promise<FetchedFile> {
  const full = { ...deps, resolve: deps.resolve ?? defaultResolver, transport: deps.transport ?? nodeTransport };
  try {
    return await withRetry(
      (attempt) =>
        withTimeout(
          async (signal) => {
            try {
              return await fetchOnce(rawUrl, opts, full, signal);
            } catch (e) {
              if (e instanceof RowFailure) {
                const transient = e.code.endsWith("_timeout") || e.code.endsWith("_network");
                if (transient) throw new RetryableAiError(e.message, { cause: e });
                throw new NonRetryableAiError(e.message, { cause: e });
              }
              throw e;
            }
          },
          opts.timeoutMs,
          { label: `fetch attempt ${attempt}` },
        ),
      { maxAttempts: 2, baseDelayMs: 250, maxDelayMs: 1000 },
    );
  } catch (err) {
    if (err instanceof RowFailure) throw err;
    const cause = (err as { cause?: unknown }).cause;
    if (cause instanceof RowFailure) throw cause;
    if (err instanceof TimeoutAiError) throw fetchFailure(opts.target, "timeout");
    throw fetchFailure(opts.target, "network");
  }
}
