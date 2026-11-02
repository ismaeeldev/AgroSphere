// Module 10.4 - pure, client-safe Field Mapping logic: boundary validation, geodesic area/perimeter,
// and the deterministic simulated analysis (computed ONCE at save time on the server).

export interface LatLng { lat: number; lng: number }
export type FieldRisk = "low" | "moderate" | "high";
export interface SimulatedAnalysis { health: number; ndvi: number; moisture: number; risk: FieldRisk }
export interface GeoJsonPolygon { type: "Polygon"; coordinates: number[][][] }

export interface FieldDTO {
  id: string;
  name: string;
  boundary: GeoJsonPolygon;
  areaAcres: number;
  perimeter: number; // metres
  simulatedAnalysis: SimulatedAnalysis;
  createdAt: string;
}

export const MIN_VERTICES = 3;
export const MAX_VERTICES = 500;
export const MAX_FIELDS_PER_CUSTOMER = 50;
export const NAME_MAX = 60;
const SQ_M_PER_ACRE = 4046.8564224;
const EARTH_R = 6371008.8;

export function toGeoJsonPolygon(points: LatLng[]): GeoJsonPolygon {
  const ring = points.map((p) => [p.lng, p.lat]);
  ring.push([...ring[0]]);
  return { type: "Polygon", coordinates: [ring] };
}

/** Open ring of {lat,lng} from a stored GeoJSON polygon (drops the closing duplicate). */
export function fromGeoJsonPolygon(g: GeoJsonPolygon): LatLng[] {
  const ring = g.coordinates[0] ?? [];
  const pts = ring.map(([lng, lat]) => ({ lat, lng }));
  if (pts.length > 1 && pts[0].lat === pts[pts.length - 1].lat && pts[0].lng === pts[pts.length - 1].lng) pts.pop();
  return pts;
}

/** Validates an untrusted body value into an open vertex list, or null. */
export function parsePoints(raw: unknown): LatLng[] | null {
  if (!Array.isArray(raw) || raw.length < MIN_VERTICES || raw.length > MAX_VERTICES) return null;
  const out: LatLng[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") return null;
    const { lat, lng } = p as Record<string, unknown>;
    if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    out.push({ lat, lng });
  }
  return out;
}

/** Validates a stored GeoJSON polygon shape. */
export function isGeoJsonPolygon(v: unknown): v is GeoJsonPolygon {
  if (!v || typeof v !== "object") return false;
  const g = v as GeoJsonPolygon;
  if (g.type !== "Polygon" || !Array.isArray(g.coordinates) || !Array.isArray(g.coordinates[0])) return false;
  return g.coordinates[0].every((c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]));
}

export function polygonAreaAcres(points: LatLng[]): number {
  if (points.length < 3) return 0;
  // Chamberlain-Duquette spherical polygon area (same formula as Leaflet.draw / Turf): geodesic on a sphere.
  const rad = Math.PI / 180;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    let dLng = (b.lng - a.lng) * rad;
    if (dLng > Math.PI) dLng -= 2 * Math.PI; // antimeridian-safe: take the short way round
    else if (dLng < -Math.PI) dLng += 2 * Math.PI;
    sum += dLng * (2 + Math.sin(a.lat * rad) + Math.sin(b.lat * rad));
  }
  return (Math.abs(sum) * EARTH_R * EARTH_R) / 2 / SQ_M_PER_ACRE;
}

/** True when any two non-adjacent edges of the (open) ring cross or touch. Planar test in lng/lat. */
export function isSelfIntersecting(points: LatLng[]): boolean {
  const n = points.length;
  const orient = (a: LatLng, b: LatLng, c: LatLng) => (b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng);
  const onSeg = (a: LatLng, b: LatLng, c: LatLng) =>
    Math.min(a.lng, b.lng) <= c.lng && c.lng <= Math.max(a.lng, b.lng) && Math.min(a.lat, b.lat) <= c.lat && c.lat <= Math.max(a.lat, b.lat);
  const cross = (p1: LatLng, p2: LatLng, p3: LatLng, p4: LatLng) => {
    const d1 = orient(p3, p4, p1), d2 = orient(p3, p4, p2), d3 = orient(p1, p2, p3), d4 = orient(p1, p2, p4);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    return (d1 === 0 && onSeg(p3, p4, p1)) || (d2 === 0 && onSeg(p3, p4, p2)) || (d3 === 0 && onSeg(p1, p2, p3)) || (d4 === 0 && onSeg(p1, p2, p4));
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // adjacent edges share a vertex
      if (cross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

export function polygonPerimeterMeters(points: LatLng[]): number {
  if (points.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLng = ((b.lng - a.lng) * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    total += 2 * EARTH_R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }
  return total;
}

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic: the same boundary always yields the same values. SIMULATED - not satellite data. */
export function simulateAnalysis(points: LatLng[]): SimulatedAnalysis {
  const rnd = mulberry32(fnv1a(points.map((p) => `${p.lat},${p.lng}`).join(";")));
  const health = Math.round(40 + rnd() * 55);
  const ndvi = Math.round((0.2 + rnd() * 0.6) * 100) / 100;
  const moisture = Math.round(20 + rnd() * 60);
  const score = (health / 95 + ndvi / 0.8 + (1 - Math.abs(moisture - 50) / 30)) / 3;
  const risk: FieldRisk = score >= 0.7 ? "low" : score >= 0.5 ? "moderate" : "high";
  return { health, ndvi, moisture, risk };
}

export function parseFieldName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.trim();
  return n.length >= 1 && n.length <= NAME_MAX ? n : null;
}

/** The EXACT Module 10.1 receiving contract: /precision-dose?areaAcres={value}&fieldId={id}. */
export function doseLink(areaAcres: number, fieldId: string): string {
  return `/precision-dose?areaAcres=${encodeURIComponent(String(Number(areaAcres.toFixed(2))))}&fieldId=${encodeURIComponent(fieldId)}`;
}

export function formatPerimeter(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}
