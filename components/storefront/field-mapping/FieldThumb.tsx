import { fromGeoJsonPolygon, type GeoJsonPolygon } from "@/lib/field-mapping/shared";

/** Static SVG-path preview of a stored boundary (no map tiles, no JS). */
export function FieldThumb({ boundary, className }: { boundary: GeoJsonPolygon; className?: string }) {
  const pts = fromGeoJsonPolygon(boundary);
  if (pts.length < 3) return <div className={className} aria-hidden />;
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const kx = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const w = Math.max((maxLng - minLng) * kx, 1e-9), h = Math.max(maxLat - minLat, 1e-9);
  const scale = 80 / Math.max(w, h);
  const ox = (100 - w * scale) / 2, oy = (100 - h * scale) / 2;
  const d = pts
    .map((p, i) => `${i ? "L" : "M"}${(ox + (p.lng - minLng) * kx * scale).toFixed(1)},${(oy + (maxLat - p.lat) * scale).toFixed(1)}`)
    .join("") + "Z";
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label="Field boundary preview" className={className}>
      <path d={d} className="fill-primary/25 stroke-primary" strokeWidth={2.5} strokeLinejoin="round" />
    </svg>
  );
}
